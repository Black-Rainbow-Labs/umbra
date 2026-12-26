# How it works

This page explains Umbra's loop: what it sends the model, how the model asks for a command, what
happens to the command, and how a turn ends. It is for anyone who wants to know why Umbra does what
it does. The code that does it is described in [Architecture](architecture.md).

## Terms used on this page

| Term | Meaning |
|---|---|
| Step | One model call and the actions it asked for |
| Action | One command the model asks Umbra to run, or one MCP tool call |
| Observation | What the model is shown after an action: the output and the return code |
| Turn | Everything from one message you send to the reply that ends it |
| Tool | A named function the model can call, such as `bash`. Each tool has a description and a list of arguments |
| Context window | The most tokens the model can read in one request |

The [glossary](glossary.md) explains every other term.

## The loop

```mermaid
flowchart TD
    T["Your task"] --> P["Build the first two messages:<br/>system prompt and task"]
    P --> Q["Ask the model"]
    Q --> R{"Did the reply ask for an action<br/>in the right format?"}
    R -- no --> E["Tell the model what was wrong"] --> Q
    R -- yes --> C{"Confirm mode?"}
    C -- yes --> Y{"You press Enter?"}
    Y -- "no, you type a reason" --> X["Tell the model the command was refused"] --> Q
    Y -- yes --> RUN
    C -- no --> RUN["Run each command in the session's shell,<br/>or call the MCP tool"]
    RUN --> O["Add the output to the messages"] --> Q
    R -- "a reply with no command" --> F["The turn ends. The reply is the answer,<br/>and your next message continues the conversation"]
```

1. **Umbra builds two messages.** The system prompt holds Umbra's instructions to the model, your
   [instruction files](discovery.md), the list of your [skills](skills.md), the text your MCP
   servers sent, and facts about the machine. The second message is your task. `umbra prompt "<task>"`
   prints both.
2. **It asks the model.** The request carries the whole list of messages and the tools the model
   may call. [What the model receives and sends](#what-the-model-receives-and-sends) lists them.
3. **It reads the reply.** A reply that asks for one or more actions in the right format goes on.
   A reply it cannot use is a format error: Umbra sends it back with what was wrong, and three in a
   row end the run.
4. **It runs each action.** In confirm mode, the default, it shows each command and waits for
   Enter. Each command runs in the session's shell. An MCP tool call goes to its server.
5. **It shows the model what happened.** Each output and return code is added to the list of
   messages as an observation, and the loop goes back to step 2.
6. **A reply with no action ends the turn.** The reply is the answer. Your next message is added to
   the same list, so the model still has everything it read and ran.

[Hooks](hooks.md) are commands you configure that run at fixed points of this loop. A
`pre_tool_use` hook runs after the reply is read and before step 4 asks for approval, and it can
deny the call. A `post_tool_use` hook runs after step 4 and can add text to the observation. A
`stop` hook runs when a reply with no action would end the turn, and it can keep the turn open. A
session with no hooks starts no hook process.

## A few rules shape everything else

- **The model's own tools are `bash` and `edit`.** It reads files with `cat`, writes new files
  with a heredoc, changes an existing file with `edit`, and runs tests the way you would. MCP tools
  are added next to them. [The tools](#the-tools) says when each tool is offered.
- **Every command runs in a new shell process, and the shell state carries over.** A command starts
  in the folder and with the exported variables the previous command ended with, as if one shell
  were kept for the session. `environment.persistent_shell` turns this on, and it is on by default.
  With `environment.persistent_shell = false`, every command starts fresh and the model writes
  `cd src && make` in one command.
- **A command's result names the folder the shell is in** whenever that is a folder below the
  working directory, such as `"cwd": "notes"`, so the model can see that an earlier `cd` is still in
  effect. `environment.show_cwd` controls this and is on by default. With the anthropic provider, the
  command that moves the shell to another folder also gets a sentence with the folder's full path.
- **A command's result lists the files it changed**, such as
  `"M Makefile: 1 line added at line 1744; line endings LF -> CRLF on 1743 lines"`, so an edit
  that touched more than it meant to is visible. `environment.change_summary` controls this and is
  on by default.
- **A copied character is checked.** When a command adds non ASCII text that appears nowhere in the
  file before, the request or any output, the entry names it with its code points and the closest
  text in the request, so a miscopied character can be checked. `environment.unseen_text_check`
  controls this and is on by default.
- **Commands can be kept in the working directory.** `environment.workspace_guard` is `off` by
  default, so every command runs. With `block`, a command whose text names a path outside the working directory, such as `find ~ -name x` or
  `cat ../../other/file`, is not run, and the model is told to work inside the working directory. A
  path you typed in a message is allowed. `ask` asks you first in confirm mode. The setting is under
  Environment in `/settings`. See [Where commands run](environment.md).
- **The history is one list.** The session journal, and the trajectory file written from it, hold
  exactly what the model saw.
- **Stdin is closed.** A command that waits for input ends instead of waiting forever. After
  `environment.timeout` seconds, 120 by default, the command and everything it started are stopped.
  The model can pass a `timeout` argument to `bash` for one slow command, up to
  `environment.max_timeout`, 600 by default.
- **Long runs are compacted.** Near 80% of the context window, old command outputs are replaced by
  a short placeholder, and if that is not enough the model summarizes the middle of the session.
  See [Long sessions and compaction](compaction.md).

## Two ways to ask for a command

| | Tool mode, the default | Text mode, `--text` |
|---|---|---|
| How the model asks | A native tool call: `bash` with a `command` | A fenced block marked `umbra_bash` |
| Best for | Current models with tool calling | Any model, including ones with no tool calling |
| Commands in one reply | One or more | Exactly one |
| MCP tools | Native tool calls named `mcp__<server>__<tool>` | A fenced block marked `umbra_mcp` with JSON |
| `edit`, `tool_search`, `recall`, `remember` and `task` | Offered when their settings allow | Not offered |

`action_format = "text"` in the config is the same as `--text`. A model on a local server that does
tool calling badly often does better in text mode.

## What the model receives and sends

This section lists everything the model can call and what comes back to it. The request carries
the tools below, and each reply names at most the tools in the request.

### The tools

| Tool | Offered when | Arguments |
|---|---|---|
| `bash` | Always in tool mode, unless `tools.disabled` names it | `command` (required) is the command text. `timeout` is optional and is the seconds to allow this command, up to `environment.max_timeout` |
| `edit` | `edit_tool` is true (the default), the run is in tool mode, and commands run in the local environment | `path`, `old_text` and `new_text` (all required), and `replace_all` (optional) |
| `tool_search` | MCP tool definitions are deferred. See [Tool search](#tool-search) | `query` (required) and `max_results` (optional) |
| `recall` | `memory.recall_tool` is true. It is false by default | `query` (required) and `all_projects` (optional) |
| `remember` | `memory.remember_tool` is true. It is false by default | `text` and `kind` (required) and `scope` (optional) |
| `task` | `agents.enabled` is true. It is false by default. See [Sub agents](sub-agents.md) | `prompt` (required) and `agent` (optional), which is `explore` or `general` |
| `mcp__<server>__<tool>` | An MCP server is ready and the tool is not deferred | The arguments the server declares |

`tools.disabled` lists built in tools that are never offered, such as `["bash", "edit"]`. A call to one
of them is refused. See [Configuration](configuration.md#agent-tools-and-what-the-model-reads-back).

In text mode no tool definitions are sent. The model writes one `umbra_bash` block, or one
`umbra_mcp` block with JSON, in its reply. See [Memory](memory.md) for `recall` and `remember`, and
[MCP](mcp.md) for MCP tools.

### The result of a command

Each action gets one observation message. In tool mode it is a JSON object. This is the result of
`echo hello > a.txt && cat a.txt`, copied from a run of Umbra 1.3.0:

```json
{
  "returncode": 0,
  "output": "hello\n",
  "changed": ["A a.txt"]
}
```

| Field | What it holds |
|---|---|
| `returncode` | The command's exit code |
| `output` | What the command printed to stdout and stderr |
| `cwd` | The folder the shell is in, when it is below the working directory and `environment.show_cwd` is true |
| `changed` | The files the command changed, when `environment.change_summary` is true and something changed |
| `exception_info` | A note when the command timed out, was interrupted or could not start |
| `full_output_file`, `note` | Present when `output_spill` saved a long output to a file |

A command that exits with code 0 and prints nothing is sent as one short line,
`{"returncode": 0, "output": ""}`, unless `compact_empty_result` is false. In text mode the same
fields are written as tags: `<returncode>`, `<output>`, and `<exception>` when there is one.

### Long output

`environment.output_limit_chars` is the most characters of one command's output the model sees. It
is unset by default, which means 20,000 for the anthropic provider and 10,000 for every other
provider. An output of that length or longer is cut to its first half and its last half, and the
result gives the number of characters left out between them. Umbra keeps at most 1 MB from each end
of an output in memory.

This is the result of `seq 1 4000` with the default limit of 10,000. The long values are shortened
here with `...`:

```json
{
  "returncode": 0,
  "output_head": "1\n2\n3\n...1219\n1220\n1221\n12",
  "output_tail": "3001\n3002\n...3999\n4000\n",
  "elided_chars": 8893,
  "warning": "Output too long."
}
```

With `output_spill = true`, an output of more than 10,000 characters is also saved whole, in a file
named `<n>.txt` in a folder next to the session's trajectory file. The trajectory file is
`~/.umbra/trajectories/<session id>.traj.json` unless `-o` names another file, and the folder is
named like the trajectory file with `.outputs` in place of `.json`. The result then holds
`full_output_file`, the path of that file, and a `note` that tells the model to search the file with
`grep -n` or read a part with `sed -n` instead of running the command again. A line of more than
2,000 characters is cut in what the model sees, and the saved file keeps the whole line. The
threshold of 10,000 characters is fixed and does not follow `environment.output_limit_chars`.
`output_spill` is false by default.

### The edit tool

`edit` replaces one exact piece of text in an existing file and changes nothing else. A new file is
written with `bash`.

The model calls `edit` with arguments such as these:

```json
{"path": "notes.txt", "old_text": "two", "new_text": "2"}
```

The result is one line, copied from a run with the folder name replaced:

```text
Edited /home/you/project/notes.txt: replaced 1 match at line 2.
```

- `old_text` must match the file exactly, including indentation, and must match once. With
  `replace_all` set to true it replaces every match.
- The file keeps its line endings, its final newline and its encoding: UTF-8, UTF-8 with a byte
  order mark, or UTF-16 with a byte order mark. Text sent with LF line endings is matched and
  written as CRLF in a CRLF file.
- A file that is not UTF-8 or UTF-16 text cannot be edited with `edit`.
- Umbra refuses to edit a file that defines the session's hooks, and tells the model that a person
  can change it outside the session. See [Hooks](hooks.md).
- `edit_tool = false` stops Umbra from offering `edit`. The model then edits with `sed` or a heredoc.
  `edit_tool_append_hint` adds a sentence to the tool's description that says to add lines at the end
  of a file with `bash`.

When an edit does not apply, the result is an error that tells the model how to fix the call:

| Error text | Cause |
|---|---|
| `old_text matches N times in <file> (at lines ...). Add surrounding lines to old_text so it matches once, or set replace_all to true.` | More than one match and `replace_all` is false |
| `old_text was not found in <file>. The closest line is line N: ...` | No match. The closest line, by shared words with the first line of `old_text`, helps the model copy the real text |
| `old_text is empty. To create a file, use bash.` | `old_text` is an empty string |

### Tool search

MCP servers can offer hundreds of tools, and every definition is sent with every request. When the
definitions of all ready MCP tools would take more than `mcp.defer_ratio` of the context window
(0.1, which is a tenth, by default), Umbra sends the model only their names and a `tool_search` tool.
On the machine Umbra was built on, every MCP server together is 229 tools and 124,715 tokens of
definitions. With deferral a "Hello" is 31,905 input tokens instead of 214,611.

`tool_search` loads definitions:

- `select:a,b` loads the tools with those exact names. A name is the full `mcp__<server>__<tool>`
  name or the tool's own name.
- Any other `query` is a keyword search. A tool matches when every word is in its name or its
  description, and tools with the words in their names come first. A `+` at the start of a word is
  ignored.
- `max_results` is the most tools a keyword search loads. It is 5 when not given, and a value is
  held between 1 and 50.
- A search that finds nothing returns return code 1 and the text `No deferred tool matches '<query>'`.

The tools found are sent with every later request and are loaded again when the session is resumed.
A deferred tool that the model calls before it was loaded is loaded when it runs.
`mcp.defer_tools` set to `always` or `never` overrides the choice. See [MCP](mcp.md).

## How a turn ends

`finish` selects how a turn ends. `finish = "reply"` is the default and is called the reply style: a
reply with no command ends the turn, as in Claude Code, and your next message continues the
conversation. `finish = "submit"` is the submit style, described [below](#the-mini-swe-agent-style).

What the model does depends on your message:

| You send | What the model does |
|---|---|
| A greeting such as "Hello" | A one line reply and no commands |
| A question about the code | Reads the code it needs, then answers |
| A request to change something | Makes the change, runs the build or tests that check it, then reports |
| An unclear request | Asks one short question. With the anthropic provider, in a run that nobody can answer, because stdin is not a terminal and it is not an ACP session, the model chooses the most reasonable reading, does the work and says in its final reply which reading it chose |

### The finish check and the requirement check

Two checks can stop a reply from ending the turn. Each sends the model one message, once per turn,
and the model then runs a command and replies again. Both need `finish = "reply"` and commands that
run in the local environment.

- **The finish check** is `finish_check`, which is false by default. When the model replies right
  after a command that changed files, with no command run since, Umbra asks it to run the command
  that shows the change works and to compare the result with each requirement of the request. Umbra
  sees a change by comparing a fingerprint of the working folder before and after each command. The
  fingerprint skips `.git`, `node_modules`, `target`, `__pycache__`, `.venv` and `.umbra`, and a
  folder of more than 20,000 entries is never counted as changed.
- **The requirement check** is `requirement_check`. `auto`, the default, is `off` for the anthropic
  provider and `short` for every other provider. `short` sends one message that asks the model to
  try inputs the rules of the request decide but its examples and tests do not show, when the turn
  changed a source code file within `requirement_check_max_requests` model calls. `message` and
  `prompt` ask the model to check each numbered or bulleted requirement of the request. The wording
  of each message has its own setting.

[Configuration](configuration.md) lists `finish_check`, `requirement_check` and the settings that
go with them. A `stop` hook runs after both checks, when neither has anything to ask.

### What counts as a format error

Umbra sends a reply back as a format error, with the reason, in these cases. The bad reply is not
kept in the history. The reason is added as a user message.

- In tool mode, a reply with no tool call and no text, or one that was cut off by the output token
  limit.
- A tool call to a name that is not in the request: `Unknown tool 'x'.`
- A `bash` call with no `command` string.
- Tool call arguments that are not a JSON object.
- In text mode, a reply with no block or with more than one: `Expected exactly 1 action, found N.`
- With `text_tool_call_check` on, a reply that writes tool call markup as text.

One bad call rejects the whole reply, so the other calls in it do not run.
`max_consecutive_format_errors` sets how many in a row end the run, 3 by default.

### Exit statuses

A turn ends with one of these exit statuses. A terminal run exits with the exit code in the table.
[Command line](command-line.md) lists the exit codes of every command.

| Exit status | Exit code | Why the turn ended |
|---|---|---|
| `Replied` | 0 | The model replied with no command |
| `Submitted` | 0 | A command printed `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT` as its first line and exited with code 0 |
| `LimitsExceeded` | 1 | The step limit or the cost limit was reached |
| `TimeExceeded` | 1 | `wall_time_limit_seconds` passed |
| `RepeatedFormatError` | 1 | Too many replies in a row could not be used |
| `ModelError` | 1 | A model call still failed after its retries |
| `Interrupted` | 130 | You pressed Ctrl+C and then ended the run |
| `UserQuit` | 1 | You ended the session with `/quit` while the agent was working. The terminal shows `■ Ended` |
| `HookBlocked` | 1 | A `user_prompt_submit` hook refused your message. The turn ends with the hook's reason |
| `HookEnded` | 1 | A hook answered `end_session` |

In a terminal, a turn that ends with `Replied` or `Submitted` waits for your next message. With
`--exit-immediately` Umbra exits instead. `umbra -q -t "<question>"` with `--exit-immediately`
prints only the answer, the way `claude -p` does.

### Limits

`step_limit`, `cost_limit` and `wall_time_limit_seconds` end a run, and 0 means no limit. In a
terminal, when the step limit or the cost limit is reached, Umbra asks:

```text
Limit reached (steps 20, cost $0.00). New limits as `steps,cost` (0 means none), or Enter to stop:
```

Type `40,2.50` to continue with 40 steps and a cost limit of 2.50 dollars. The new limits count from
the point where the session was resumed, so a resumed session starts with a fresh count. An editor
session over ACP counts each request on its own. Enter alone ends the run with `LimitsExceeded`.
Without a terminal, Umbra ends the run without asking.

### The mini-swe-agent style

`finish = "submit"`, or `--finish submit`, keeps mini-swe-agent's behavior for benchmark runs. The
task is framed as an issue to solve, every reply must run a command, and the run ends when a
command prints `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT` as its first line and exits with code 0. A
mini-swe-agent YAML config passed with `-c` sets it. In the reply style that command still ends a
turn.

## The prompt cache

A provider keeps the start of a request it has already read, so the next request with the same
start costs less and is answered sooner. Umbra changes earlier messages as little as it can so the
cache keeps matching. [Models and credentials](providers.md) has the rules and the cache
breakpoints Umbra sets.

## Where to go next

- [Long sessions and compaction](compaction.md): what happens when a session nears the context window.
- [Hooks](hooks.md): commands that run before and after tool calls, when the model ends its turn, and at six other points.
- [Modes](modes.md): confirm, yolo and human mode, and refusing a command.
- [Where commands run](environment.md): the local shell, the persistent shell, Docker and the workspace guard.
- [Ctrl+C and steering](interrupting.md): stop a run or type while it works.
- [The terminal view](terminal.md): what each part of the screen shows.
- [Architecture](architecture.md): the code behind each step.
