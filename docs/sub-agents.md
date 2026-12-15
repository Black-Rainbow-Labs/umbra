# Sub agents

A sub agent runs one task in a separate conversation and gives the main conversation only its
report. The model starts one with the `task` tool. The commands the sub agent runs and their
output never enter the main conversation, so a search across many files or a long log costs the
main conversation only the size of the report.

The `task` tool is off by default. Sub agents are being measured against the same sessions without
them, and the setting stays off until the numbers say otherwise.

## Turning sub agents on

```toml
[agents]
enabled = true
```

`--agents` turns them on for one run and `--no-agents` turns them off for one run. The tool is
offered only in tool mode with replies (the default), so `--text` and `--finish submit` do not offer
it.

## The two agents

| Agent | May change files | Most requests | What the report holds |
|---|---|---|---|
| `explore` (the default) | No | `agents.explore.steps`, 20 | The answer first, each place to read as `path:line` or `path:start-end`, and what was and was not checked |
| `general` | Yes | `agents.general.steps`, 40 | What changed and why, the command that checks the change and its result, and what is left |

A sub agent never has more requests than the main conversation has left under `--step-limit`. On
its last request it is told to reply with its report, and the tool calls of that reply do not run.

An `explore` sub agent is refused the `edit` tool and every command that writes a file, with a
result that starts with `Refused: this sub task is read only.` The check reads the text of the
command, the same check [plan mode](plan-mode.md) uses, so a command that builds its write while it
runs is not stopped. A file it changed anyway is named in the result with a warning.

A sub agent cannot start another sub agent, and it has no memory tools. It cannot ask the person a
question. In confirm mode its commands ask for approval like any other command.

## What a sub agent starts with

| Context | The sub agent's first messages |
|---|---|
| `inherit` | A copy of the main conversation, then a short directive with the task as the result of its own `task` call. With `agents.directive_place = "message"`, the result says only that the sub task started, and the directive follows as a user message |
| `fresh` | The main conversation's system message, then one message with the task and the person's messages of this turn as background |

With `agents.context = "auto"`, the default, `general` starts fresh on the `anthropic` kind and
inherits on every other provider. On Claude an inherited `general` sub agent cost about three times
as much as a fresh one in the evals and finished fewer tasks. `explore` starts fresh when the
provider keeps a conversation's prompt cache while another conversation runs, and inherits
otherwise. A copied conversation costs nothing to send again on a server that keeps it in the
cache, and a short fresh start is cheaper on a server that charges for each cached token read.

| Provider | Keeps several conversations cached |
|---|---|
| `anthropic` kind | Yes |
| `openai` kind on another machine | Yes |
| `openai` kind on this machine, such as llama.cpp | No |

`providers.<name>.cache_keeps = "one"` or `"many"` sets the answer for one provider.
`agents.context = "inherit"` or `"fresh"` makes every sub agent start that way.

## The result

The main conversation receives one tool result:

```text
sub agent: explore, done, 1 command, 0 s
report (the sub agent's own account):
The cap is at notes.txt:2. Also notes.txt:9.
excerpts (copied from the files by Umbra):
--- notes.txt:2
retry cap 5
not found: notes.txt:9 (the file has 3 lines)
changed: none
```

| Part | Written by | What it holds |
|---|---|---|
| First line | Umbra | The agent, how it ended (`done`, `step limit`, `interrupted`, `model error`, `format errors`, `time limit` or `stopped`), the commands it ran and how many failed, and the time |
| `report` | The sub agent | Its final reply, at most `agents.report_chars` characters. A longer report keeps its first three quarters and its last quarter, and the whole report is saved beside the sub agent's journal |
| `excerpts` | Umbra | The lines of each `path:line` or `path:start-end` the report cites inside the working directory, up to 80 lines each and `agents.excerpt_chars` characters in all. A place that does not exist is listed as `not found` |
| `changed` | Umbra | The files the sub agent's commands changed |
| `after the last change` | Umbra | When files changed: up to three commands run after the last change, each with its return code |

The parts Umbra writes are what Umbra saw, so a report that says the tests pass can be read next to
the return code of the test command:

```text
changed: M notes.txt: 1 line changed at line 2
after the last change: `grep -c 'cap 9' notes.txt` returned 1
```

## Limits, totals and Ctrl+C

- Each request of a sub agent has the header `x-umbra-agent`, such as `x-umbra-agent: explore 1`,
  so a proxy or a server log can tell its requests from the main conversation's.
- The sub agent's requests, tokens and cost are added to the session's totals when it ends, so
  `--step-limit` and `cost_limit` count them.
- Ctrl+C stops the sub agent's running command or request. The sub agent ends with `interrupted`,
  and the main conversation then handles the Ctrl+C as it always does.
- Lines typed while a sub agent runs wait for the main conversation's next request.

## Hooks

`pre_tool_use` and `post_tool_use` hooks run for the `task` call itself, under the tool name
`task`, and for each tool call of the sub agent. The input of a sub agent's tool call
has an `agent` field with its number and name, such as `{"number": 1, "name": "explore"}`. The
`stop`, `session_start`, `user_prompt_submit` and `session_end` hooks do not run for a sub agent.
See [Hooks](hooks.md).

## Where a sub agent is saved

| File | What it holds |
|---|---|
| `<session>.traj.agents/<n>.traj.journal.jsonl` | The sub agent's journal, beside the session's own. For a sub agent that copied the conversation, only the messages after the copy are written, and the first line names the session's journal and the number of copied messages |
| `<session>.traj.agents/<n>.traj.report.md` | The whole report, when it was longer than `agents.report_chars` |
| `info.sub_agents` in the session | One record for each sub agent: agent, context, status, requests, commands, tokens, cost, time, changed files and the size of its result |

The session's own history holds only the `task` call and its result, so `--resume`, `--fork` and
`--at` work as they do for any session. A session that ended while a sub agent ran is resumed with
the result "The sub task did not finish before the session ended."

## What you see

The inline view prints one line when a sub agent starts and one when it ends, and the sub agent's
commands between them. The fullscreen view adds each command of the sub agent to the open command
group, with the agent's name and number in front of it, such as `[explore 1] grep -n retry notes.txt`.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `agents.enabled` | `false` | Offer the `task` tool |
| `agents.context` | `auto` | `auto`, `inherit` or `fresh`, as described above |
| `agents.report_chars` | `2400` | Characters of a report kept in the result |
| `agents.excerpt_chars` | `6000` | Characters of excerpts in the result. `0` copies none |
| `agents.brief_request` | `true` | A sub agent with a fresh start gets the person's messages of the turn as background |
| `agents.brief_read_less` | `false` | A sub agent with a fresh start is told to read only what the task needs and to pull out the lines that matter with shell commands before it reads a whole file |
| `agents.directive_place` | `result` | Where a sub agent that inherits the conversation reads its task: `result`, the result of its own `task` call, or `message`, a user message after a short result |
| `agents.tool_wording` | `default` | The description of the `task` tool the model reads. `use_list` adds a list of when to use the tool, `self_list` a list of when to do the work yourself, and `short` is only the sentence that says what the tool does |
| `agents.explore.steps` | `20` | The most requests of an `explore` sub agent |
| `agents.general.steps` | `40` | The most requests of a `general` sub agent |
| `providers.<name>.cache_keeps` | unset | `one` or `many`, as described above |
