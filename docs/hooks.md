# Hooks

A hook is a command you configure that Umbra runs at a fixed point of a session. This page shows
three hooks you can copy, then lists every event, setting and matcher, explains how Umbra asks you
before it runs the hooks of a project, and describes exactly what a hook receives and answers.

A hook can stop a tool call, change its input, add text for the model, or keep a turn open until a
check passes. Hooks run on this machine, also when the bash tool runs in Docker. A session with no
hooks starts no hook process and sends the model the same requests as an Umbra without hooks.

| Term | Meaning |
|---|---|
| hook | One `[[hooks.<event>]]` table in a config file: a command and the conditions under which it runs |
| event | A point of a session where hooks run, such as `pre_tool_use`. [The events table](#events) lists all nine |
| matcher | The `tool`, `command` and `paths` keys that decide which calls a hook runs for |
| answer | What Umbra reads from the hook's exit code and standard output |
| stop hook | A hook on the `stop` event. It can keep a turn open |
| project hook | A hook in the project's `.umbra/config.toml`. It runs only after you approve it |

[The glossary](glossary.md) explains the other words this page uses.

## A first hook: block a command

This hook stops every `git push` the model asks for. Put it in `~/.umbra/config.toml`:

```toml
[[hooks.pre_tool_use]]
name = "no push"
tool = "bash"
command = "git push"
run = "echo 'pushing is not allowed here' >&2; exit 2"
```

`pre_tool_use` runs before every tool call. `tool = "bash"` and `command = "git push"` limit the hook
to bash calls whose command contains `git push`. `run` is the command the hook starts. Exit code 2
blocks the call, and the text on standard error is the reason.

`umbra hooks test` runs the hooks that match a sample input, with no model:

```text
$ umbra hooks test pre_tool_use --command "git push origin"
input fields for pre_tool_use:
{
  "tool_call_id": "test",
  "tool_input": {
    "command": "git push origin"
  },
  "tool_name": "bash"
}

pre_tool_use "no push" exit 2 60 ms deny
  stdout:
  stderr: pushing is not allowed here
  answer: {"context":null,"decision":"deny","end_session":false,"message":null,"reason":"pushing is not allowed here","updated_input":null,"updated_output":null}
```

When the model asks for `git push origin main` in a real run, the call does not run. The model gets a
tool result that says the hook denied the call and gives the text the hook wrote to standard error.
The runs on this page use the `replay` provider, which returns the model's replies from a file, so
every run is the same ([Models and credentials](providers.md) describes it):

```text
$ umbra -m replay/push.json -y "push the branch" < /dev/null
❯ push the branch

● I will push the branch.
  $ git push origin main
  ⎿  This call was not run. The hook "no push" denied it. Reason: pushing is not allowed here
     exit -1

● The push was refused by a hook, so I stopped.
  session /home/you/.umbra/trajectories/1796593947173.traj.journal.jsonl
```

The other calls in the same reply still run. `umbra hooks log` prints what the hook did:

```text
$ umbra hooks log
pre_tool_use "no push" exit 2 59 ms deny
```

## Run the tests when the model ends its turn

A hook on the `stop` event runs when the model replies with no tool call. A stop hook that exits with
code 2 sends its standard error to the model as a new message, and the model works on. This hook
runs the project's tests and keeps the turn open while they fail. Put it in the project's
`.umbra/config.toml`:

```toml
[[hooks.stop]]
name = "tests"
when_changed = true
timeout = 300
run = 'out=$(npm test --silent 2>&1) || { echo "$out" | tail -n 20 >&2; exit 2; }'
```

`when_changed = true` runs the hook only when the turn changed a file. `timeout = 300` gives the tests
five minutes. The hook prints the last 20 lines of the test output, so the model sees why the tests
failed. Because the hook is in the project's file, Umbra asks you to approve it the first time. See
[Project hooks and approval](#project-hooks-and-approval).

In this run the model changes `sum.js` so that it multiplies, and the first reply ends the turn. The
tests fail, so the hook keeps the turn open. The model fixes the file, and the second reply ends the
turn:

```text
$ umbra -m replay/tests.json -y "make sum add" < /dev/null
❯ make sum add

● I will change the operator.
  → umbra.edit {"new_text":"a * b","old_text":"a - b","path":"sum.js"}
  ⎿  Edited /home/you/project/sum.js: replaced 1 match at line 1.

● The change is done.
  ⚑ a stop hook kept the turn open: tests

● The tests still fail. I will use addition.
  → umbra.edit {"new_text":"a + b","old_text":"a * b","path":"sum.js"}
  ⎿  Edited /home/you/project/sum.js: replaced 1 match at line 1.

● sum now adds, and the tests pass.
```

`umbra hooks log` shows the two runs of the hook:

```text
$ umbra hooks log
stop "tests" exit 2 965 ms block
stop "tests" exit 0 1021 ms none
```

Stop hooks cannot keep a turn open forever. See [The stop event](#the-stop-event).

## Format a file after an edit

A hook on the `post_tool_use` event runs after a tool call returns. This hook runs `rustfmt` on every
Rust file the `edit` tool changed. Put it in `~/.umbra/config.toml`:

```toml
[[hooks.post_tool_use]]
name = "rustfmt"
tool = "edit"
paths = ["*.rs"]
run = "rustfmt --edition 2021 $UMBRA_CHANGED_FILES"
```

`UMBRA_CHANGED_FILES` holds the files the call changed, separated by spaces. `paths = ["*.rs"]`
limits the hook to Rust files. In this run the model writes a line with no spaces, and the hook
formats the file:

```text
$ cat main.rs
fn main(){println!("hi")}
$ umbra -m replay/fmt.json -y "print a variable" < /dev/null
❯ print a variable

● I will print a variable.
  → umbra.edit {"new_text":"let x=1;println!(\"{}\",x)","old_text":"println!(\"hi\")","path":"main.rs"}
  ⎿  Edited /home/you/project/main.rs: replaced 1 match at line 1.

● main.rs prints x.
$ cat main.rs
fn main() {
    let x = 1;
    println!("{}", x)
}
```

When a `post_tool_use` hook changes a file the call had just written, as `rustfmt` does here, the
model gets a line that names the file, so its next edit starts from the new content.

## Events

A hook is attached to one event. Nine events exist.

| Event | When it runs | What the hook can do |
|---|---|---|
| `session_start` | After a session opens or is resumed. `source` is `new` or `resume` | `context` or plain output adds text to the first user message. `env` sets environment variables for later commands |
| `user_prompt_submit` | Each time a line you typed enters the history: the first task, a follow up, a line typed while the agent works | `decision: "block"` with `reason` refuses the line. `context` or plain output adds text to that message |
| `pre_tool_use` | After the model's reply is read and before the approval prompt, once per tool call | `decision` set to `allow`, `deny` or `ask`. `updated_input` replaces the tool input. `context` adds text to the tool result |
| `post_tool_use` | After a tool call returns, once per tool call | `context` adds feedback after the tool result. `decision: "block"` with `reason` is feedback too. `updated_output` replaces the output the model sees |
| `pre_compact` | Before compaction clears old outputs or summarizes the history | `context` adds focus text for the summary. `decision: "block"` stops a `/compact` you typed |
| `post_compact` | After compaction | `context` or plain output adds text to the newest message |
| `stop` | When the model replies with no tool call and the finish check has nothing to ask | `decision: "block"` with `reason` keeps the turn open, up to `hooks.max_stop_blocks` times in a row |
| `notification` | When Umbra starts waiting for you: an approval prompt, or the end of a turn in the terminal | Nothing. Use it for a desktop notice |
| `session_end` | When the session closes. `reason` is `exit`, `interrupt`, `limit` or `error` | Nothing |

`end_session: true` and `message` work on every event. [What a hook answers](#what-a-hook-answers)
describes each field.

`pre_compact` blocks only a compaction you started with `/compact`. A `pre_compact` hook that blocks
an automatic compaction has no effect. [Long sessions and compaction](compaction.md) explains the
compaction passes.

## Configuration

Each hook is one `[[hooks.<event>]]` table. Hooks from every config file are joined: the ones in
`~/.umbra/config.toml` come first, then the project's `.umbra/config.toml`, then each file given
with `-c`. Only TOML files can define hooks, so a YAML file given with `-c` defines none. Hooks
cannot be defined on the command line. [Configuration](configuration.md) explains how the other
settings of the config files merge.

| Key | Default | Meaning |
|---|---|---|
| `name` | the event and the hook's place in the list, such as `stop 1` | The name that messages and records use |
| `run` | required | A list such as `["node", "check.mjs"]` starts the program with no shell. A string runs in the bash tool's shell with no profile and no rc file |
| `tool` | every tool | A glob for the tool name. See [Matchers](#matchers) |
| `command` | every command | A regular expression searched for in the bash command |
| `paths` | every file | One glob or a list of globs for the files the call concerns |
| `timeout` | `60` | Seconds before the hook is stopped. `0` is read as `1`. A hook that runs out of time is a hook error |
| `on_error` | `"warn"` | `"warn"` shows a notice and goes on. `"block"` treats a hook error as a block. Any other value is read as `"warn"` |
| `background` | `false` | Start the hook and do not wait for it. Its answer has no effect |
| `persistent` | `false` | Keep one process for the session. See [Persistent hooks](#persistent-hooks) |
| `when_changed` | `false` | For `stop`: run only when the turn changed a file |

A hook with both `persistent = true` and `background = true` never runs.

The event name in the table header can be written Claude Code's way. `[[hooks.PreToolUse]]` works
the same as `[[hooks.pre_tool_use]]`, and so does `umbra hooks test PreToolUse`. A table header with
an unknown event name prints a line on standard error, such as ``[hooks] has an unknown event `bogus` ``.

Three settings in `[hooks]` apply to every hook:

| Setting | Default | Meaning |
|---|---|---|
| `hooks.enabled` | `true` | `false` turns every hook off. `--no-hooks` does the same for one run |
| `hooks.max_stop_blocks` | `3` | How many times in a row stop hooks may keep one turn open |
| `hooks.output_limit_chars` | `4000` | The most hook text one call or event adds for the model. A value under 200 is raised to 200 |

### How Umbra starts the program

A list in `run` is started directly after its first item is found on `PATH`. A string in `run` runs
in the bash tool's shell, started with `--noprofile --norc` when the shell is bash.

- On Windows a `.cmd` or `.bat` program runs through `cmd /c`.
- A `.ps1` program runs through `pwsh -NoProfile -ExecutionPolicy Bypass -File`. Umbra uses
  `powershell` when `pwsh` is not on `PATH`.
- The hook runs in the project folder, with the variables in [Environment variables](#environment-variables).
- When a session starts, Umbra checks that the first item of every list exists, and says so once if
  it does not. On Windows it also says when `python` is the Microsoft Store stub, which opens the
  Store instead of running Python.
- A hook with a matcher that is not valid is left off, and a notice names the pattern, such as
  `hook "x" in <file> is off: command pattern ...`.
- A hook that runs past its `timeout` is stopped together with every process it started. Ctrl+C
  stops a running hook the same way, with the notice `was stopped by Ctrl+C`.

When two hooks of the same event match one call and have the same `run`, the program runs once.

## Matchers

A hook with no matcher runs for every event of its kind. A hook with more than one matcher runs only
when every matcher matches.

### The tool matcher is a glob

`tool` is a glob, not a regular expression. Umbra compares it with the whole tool name and ignores
case, so `Bash` matches `bash`. The tool names are `bash`, `edit`, `tool_search`, `recall`,
`remember`, `task`, and `mcp__<server>__<tool>` for the tools of an MCP server. A tool call made by
a [sub agent](sub-agents.md) has an `agent` field in its input with the sub agent's number and name.

| Pattern | Meaning |
|---|---|
| `\|` | Separates alternatives. `bash\|edit` matches both tools |
| `*` | Any characters, including `_`. `mcp__fs__*` matches every tool of the `fs` server |
| `?` | One character |
| `{a,b}` | Either word |
| `[abc]` and `[!abc]` | One character from the set, or one character not in it |
| Any other character | Itself. `.` is a dot, so `mcp__.*` matches nothing |

`umbra hooks test` shows the matcher at work. The hook `mcp__fs__*|edit` runs for an MCP tool of the
`fs` server and runs for no tool of another server:

```text
$ umbra hooks test PreToolUse --tool mcp__fs__write_file
...
pre_tool_use "fs only" exit 0 64 ms none
  stdout:
  stderr: matched
$ umbra hooks test pre_tool_use --tool mcp__other__x
...
No hook matches this input.
```

### The command matcher is a regular expression

`command` is a regular expression in the syntax of the Rust `regex` crate. Umbra searches for it
anywhere in the bash command and does not ignore case. `command` matches only bash calls. A hook with
`command` and no `tool` runs for bash calls only.

### The paths matcher is a list of globs

`paths` matches the files a call concerns: the path of an `edit`, or the files a command changed.
The hook runs when any file matches any glob. An event that has no files, such as a `pre_tool_use`
call to bash, never matches a hook that has `paths`.

| Pattern | Meaning |
|---|---|
| `*` | Any characters inside one folder name |
| `**` | Any characters across folders. `src/**` matches every file under `src` |
| `?` | One character other than `/` |
| `{a,b}` | Either word. `*.{ts,tsx}` matches both extensions |
| `[...]` | One character from the set. `[!...]` is one character not in it |

A glob with no `/` matches the file name in any folder, so `*.py` matches `a.py` and `src/deep/a.py`.
The files are relative to the folder Umbra runs in, with `/` as the separator. A path outside that
folder stays absolute. The `changed_files` field of the input and `UMBRA_CHANGED_FILES` use the same
form.

### A command that writes a file counts as an edit

In `post_tool_use`, a bash command that changed files also matches `tool = "edit"`. The hook then
runs after a command that wrote a file, such as a code generator. Its input has `tool_name` set to
`bash` and `tool_input` set to the command, so the hook reads the files from
`tool_response.changed_files` and not from a path in `tool_input`:

```text
$ umbra hooks test post_tool_use --tool bash --command "cargo fix" --path main.rs
input fields for post_tool_use:
{
  "tool_call_id": "test",
  "tool_input": {
    "command": "cargo fix"
  },
  "tool_name": "bash",
  "tool_response": {
    "changed_files": [
      "main.rs"
    ],
    "duration_ms": 0,
    "output": "",
    "returncode": 0,
    "timed_out": false
  }
}

post_tool_use "rustfmt" exit 0 118 ms none
  stdout:
  stderr:
  answer: {"context":null,"decision":null,"end_session":false,"message":null,"reason":null,"updated_input":null,"updated_output":null}
```

A `pre_tool_use` hook runs before the command, when the changed files are not known. A `pre_tool_use`
hook that has to stop a write made by a command needs `tool = "bash"` with `command`.

## Project hooks and approval

Hooks in `~/.umbra/config.toml` and in a file given with `-c` run without asking. Hooks in a
project's `.umbra/config.toml` run only after you approve them, because anyone who can change the
project can change them.

- In the terminal, Umbra lists the project's hooks and asks once. `y` runs them and records the
  approval. Enter skips them for this session.
- Umbra asks only when standard input and standard output are both a terminal, or when the
  fullscreen view is open. A run with piped input or output, and an editor session started with
  `umbra acp`, has nobody to ask. The project's hooks do not run, and a notice names the command that
  approves them.
- `umbra hooks trust` lists the project's hooks and records the approval.
- `--trust-project-hooks` runs them for one run and records nothing.

This is what a session prints in a project whose hook is not approved:

```text
$ umbra -m replay/tests.json -y "make sum add" < /dev/null
❯ make sum add

▲ 1 project hook in /home/you/project/.umbra/config.toml is not approved and did not run. Run `umbra hooks trust` in this folder to approve them
```

`umbra hooks trust` records the approval:

```text
$ umbra hooks trust
Approving these hooks for /home/you/project:
  stop "tests": out=$(npm test --silent 2>&1) || { echo "$out" | tail -n 20 >&2; exit 2; }
Approved. They run in new sessions in this project until the hooks change.
```

The approval is the SHA-256 of the project's hook definitions, kept in `~/.umbra/trusted-hooks.json`
with the project's folder as the key. The hash covers every key that changes what runs or when. For
a hook whose `run` is a list, it also covers the content of each argument that is an existing file of
at most 1,000,000 bytes, so a changed hook script needs a new approval too. Any change to the
definitions needs a new approval.

During a session, the `edit` tool does not change a file that defines the session's hooks, and a
command that changes one gives a notice. Changed hooks do not run until a new session.

## The umbra hooks command

`umbra hooks` has four subcommands. Each takes `--cwd <folder>`, which decides the project, and
`-c <file>`, which adds a config file. Both default to the current folder and no extra file.

| Command | What it does |
|---|---|
| `umbra hooks list` | Every hook Umbra would load for this folder: event, name, matchers, command, file, and whether it is `trusted`, `approved` or `not approved` |
| `umbra hooks test <event> [--tool T] [--command C] [--path P]` | Runs the hooks that match a sample input and prints what each received and answered. Project hooks run here without approval, because you asked for it. `--command` with no `--tool` means `bash`. Prints `No hook matches this input.` when nothing matches |
| `umbra hooks trust` | Lists the project's hooks and records the approval |
| `umbra hooks log [session]` | The hook runs of the newest session that has any, or of the session id you name |

In a session, `/hooks` prints each hook, then the number of hook runs and failures so far, or
`This session has no hooks.`. Two options turn the hooks off or on for one run:

| Option | What it does |
|---|---|
| `--no-hooks` | Runs no hooks in this run |
| `--trust-project-hooks` | Runs the project's hooks in this run without asking |

`umbra hooks list` prints three lines for each hook:

```text
$ umbra hooks list
post_tool_use "rustfmt" [tool edit; paths *.rs]
  run: rustfmt --edition 2021 $UMBRA_CHANGED_FILES
  file: /home/you/.umbra/config.toml (trusted)
pre_tool_use "no push" [tool bash; command /git push/]
  run: echo 'pushing is not allowed here' >&2; exit 2
  file: /home/you/.umbra/config.toml (trusted)
stop "tests"
  run: out=$(npm test --silent 2>&1) || { echo "$out" | tail -n 20 >&2; exit 2; }
  file: /home/you/project/.umbra/config.toml (not approved)
```

The list prints the `command` matcher between slashes, and the `tool` and `paths` matchers as
written. `umbra hooks log` prints one line for each run: the event, the hook, the exit code, how long it
took, and the decision, followed by any error or warning.

## Protocol reference

This part describes exactly what Umbra sends to a hook and how it reads the answer. Read it when you
write a hook program. The examples above need none of it.

### What a hook receives

One JSON object on standard input, followed by a newline. This is the input of a `pre_tool_use` hook
in a run that gave the model the `replay` provider, with the paths shortened:

```json
{"cwd":"/home/you/project","hook_event_name":"PreToolUse","hook_name":"log","model":"replay/push.json","permission_mode":"yolo","project_dir":"/home/you/project","run_mode":"print","session_id":"1796594069906","tool_call_id":"replay_1_0","tool_input":{"command":"git push origin main","timeout":null},"tool_name":"bash","transcript_path":"/home/you/.umbra/trajectories/1796594069906.traj.json","umbra_version":"1.3.0"}
```

Every event has these fields:

| Field | Value |
|---|---|
| `hook_event_name` | The event in Claude Code's spelling, such as `PreToolUse`, so a script written for Claude Code finds the value it expects |
| `hook_name` | The `name` of the hook |
| `session_id` | The session's id |
| `cwd` | The folder the hook runs in |
| `project_dir` | The project folder |
| `transcript_path` | The session's trajectory path. The session's journal is the file with the same name that ends in `.traj.journal.jsonl` |
| `run_mode` | `terminal`, `print` or `acp`. `umbra hooks test` sends `test` |
| `permission_mode` | `confirm`, `yolo`, `human` or `refuse` |
| `model` | The model as `provider/model` |
| `umbra_version` | The Umbra version |

Paths are in the form the operating system uses. Each event adds its own fields:

| Event | Fields |
|---|---|
| `pre_tool_use` | `tool_name`, `tool_input`, `tool_call_id` |
| `post_tool_use` | The same three, and `tool_response` with `output`, `returncode`, `duration_ms`, `changed_files` and `timed_out` |
| `user_prompt_submit` | `prompt` |
| `session_start` | `source`: `new` or `resume` |
| `pre_compact`, `post_compact` | `trigger`: `auto`, `manual` or `overflow` |
| `stop` | `stop_hook_active`, `blocks_so_far`, `changed_files`, `last_assistant_message` |
| `notification` | `message`, `kind` (`approval` or `turn_end`) |
| `session_end` | `reason` |

For bash, `tool_input` is `{"command": ..., "timeout": ...}`. For `edit` and MCP tools it is the
call's arguments.

### Environment variables

| Variable | Value |
|---|---|
| `UMBRA_PROJECT_DIR` | The project folder |
| `UMBRA_HOOK_EVENT` | The event, such as `pre_tool_use` |
| `UMBRA_CHANGED_FILES` | The files the call or turn changed, separated by spaces and quoted for the shell. Only on events that concern files |
| `PYTHONUTF8` | `1`, so a Python hook on Windows reads and writes UTF-8 |

The variables of `environment.env` and the session variables every command gets are set too.

### What a hook answers

The exit code has the meanings Claude Code gives it:

| Exit code | Meaning |
|---|---|
| 0 | Success. Standard output is read as described below |
| 2 | Block. Standard error is the reason. On `pre_tool_use` the call is denied, on `stop` the turn goes on, on `user_prompt_submit` the line is refused, on `post_tool_use` standard error is feedback for the model, under a line that says a check the project runs failed and the change does not meet the rules of the project yet |
| Any other code, a timeout, or a program that cannot start | A hook error. Umbra shows a notice with the first line of standard error that names an error, and the session goes on unless `on_error = "block"` |

After exit code 0, Umbra reads standard output in this order:

1. Empty output is no answer.
2. One JSON object is the hook's answer.
3. Text followed by a JSON object on the last line: Umbra uses the last line and shows a notice.
4. Output that starts with `{` and is not valid JSON is plain text, and a notice says so.
5. Any other output is plain text. On `session_start`, `user_prompt_submit` and `post_compact` it is
   text for the model. On other events it is only recorded.

These are the fields of an answer:

| Field | Events | Meaning |
|---|---|---|
| `decision` | `pre_tool_use`: `allow`, `deny`, `ask`. `stop`, `user_prompt_submit`, `post_tool_use`, `pre_compact`: `block` | The decision |
| `reason` | With a decision | The text the model gets for a deny or a block |
| `context` | Every event that adds text | Text for the model |
| `updated_input` | `pre_tool_use` | The tool input that runs instead |
| `updated_output` | `post_tool_use` | The output the model sees instead |
| `env` | `session_start` | Variables for later commands |
| `message` | Every event | Text shown to you and not to the model |
| `end_session` | Every event | `true` ends the session after this event. The session's stated reason is `reason`, or `the hook "<name>" ended the session` when the hook gave none |

Umbra also reads the answer Claude Code hooks print: `hookSpecificOutput` with
`permissionDecision`, `permissionDecisionReason`, `updatedInput`, `updatedOutput` and
`additionalContext`, and the top level `continue`, `stopReason` and `systemMessage`. A field Umbra does not know, or a field of the wrong type,
gives a notice that names it.

### How the answers of several hooks are combined

- The matching hooks of one event start at the same time, and Umbra waits for all of them.
- On `pre_tool_use` a `deny` from any hook wins, then `ask`, then `allow`. `allow` skips the
  approval prompt for that call. `ask` shows the prompt in the terminal also in yolo mode. In a run
  with no terminal, such as an editor session, `ask` follows the mode.
- When two hooks replace the input of one call, the first in configuration order wins and a notice
  says so. The same holds for `updated_output`.
- Text from several hooks is joined in configuration order, each part under its hook's name, and
  cut to `hooks.output_limit_chars` with the start and the end kept. The whole text is saved as
  `hook-output-<n>.txt` in a folder named `<session>.traj.hooks` beside the session's other files in
  `~/.umbra/trajectories/`, and the cut text names the file.
- When a hook prints the same feedback it printed last time in this turn, the model gets one line
  that says the output is the same.
- A hook's standard output and standard error are each cut at 1,000,000 bytes, with a notice.

### The stop event

Stop hooks run when the model ends its turn with a reply and the finish check has nothing to ask.
A block sends the hook's feedback to the model as a new message and asks for another reply. The
turn ends anyway, with a notice, when stop hooks have kept it open `hooks.max_stop_blocks` times in
a row, or when a stop hook gives the same feedback twice in a row with no tool call between. The
step limit and the cost limit still apply.

### Persistent hooks

A hook with `persistent = true` starts one process the first time it matches and keeps it for the
session. Umbra writes one JSON line per event to its standard input and reads one JSON line from
its standard output. The answer line is the same object as above, and `"exit_code": 2` with a
`reason` is a block. A process that does not answer within `timeout` is stopped, and the next event
starts a new one. The process is stopped when the session closes.

Use a persistent hook for a check that is slow to start, such as one that loads a large program.
This Node program answers each line, and denies a command that contains `rm -rf`:

```js
import { createInterface } from "node:readline";

for await (const line of createInterface({ input: process.stdin })) {
  const event = JSON.parse(line);
  const command = event.tool_input?.command ?? "";
  const answer = command.includes("rm -rf") ? { decision: "deny", reason: "rm -rf is not allowed here" } : {};
  console.log(JSON.stringify(answer));
}
```

It is configured with `persistent = true` and a `run` list. Save the program as `guard.mjs`:

```toml
[[hooks.PreToolUse]]
name = "guard"
tool = "Bash"
persistent = true
run = ["node", "guard.mjs"]
```

```text
$ umbra hooks test pre_tool_use --command "rm -rf build"
...
pre_tool_use "guard" exit 0 59 ms deny
  stdout: {"decision":"deny","reason":"rm -rf is not allowed here"}
  stderr:
  answer: {"context":null,"decision":"deny","end_session":false,"message":null,"reason":"rm -rf is not allowed here","updated_input":null,"updated_output":null}
```

## Records

Each hook run is recorded with the event, the hook, its file, how long it took, the exit code, the
decision, any warning, and the first 2,000 characters of standard output and standard error. The
records are in the `hooks` field of the message they belong to and in `<session>.traj.hooks.jsonl`
in `~/.umbra/trajectories/`. [Files Umbra keeps](files.md) lists every file Umbra writes.
