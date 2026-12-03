# Hooks

A hook is a command you configure that Umbra runs at a fixed point of a session: before a tool
call, after a tool call, when the model ends its turn, and at six other points. A hook can stop a
tool call, change its input, add text for the model, or keep the turn open until a check passes.
Hooks run on this machine, also when the bash tool runs in Docker.

A session with no hooks starts no hook process and sends the model the same requests as an Umbra
without hooks.

## A first hook

This hook stops every `git push` the model asks for. Put it in `~/.umbra/config.toml`:

```toml
[[hooks.pre_tool_use]]
name = "no push"
tool = "bash"
command = "git push"
run = "echo 'pushing is not allowed here' >&2; exit 2"
```

Exit code 2 blocks the call. The model gets a tool result that says the hook denied the call and
gives the text the hook wrote to stderr. The other calls in the same reply still run.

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

## Events

| Event | When it runs | What the hook can do |
|---|---|---|
| `session_start` | After a session opens or is resumed. `source` is `new` or `resume` | Add text to the first user message. Set environment variables for later commands with `env` |
| `user_prompt_submit` | Each time a line you typed enters the history: the first task, a follow up, a line typed while the agent works | Refuse the line with a reason. Add text to that message |
| `pre_tool_use` | After the model's reply is read and before the approval prompt, once per tool call | Allow, deny or ask. Replace the tool input. Add text to the tool result |
| `post_tool_use` | After a tool call returns, once per tool call | Add feedback after the tool result. Replace the output the model sees |
| `pre_compact` | Before compaction clears old outputs or summarizes the history | Add focus text for the summary. Block a `/compact` you typed |
| `post_compact` | After compaction | Add text to the newest message |
| `stop` | When the model replies with no tool call and the finish check has nothing to ask | Keep the turn open with feedback, up to `max_stop_blocks` times in a row |
| `notification` | When Umbra starts waiting for you: an approval prompt, or the end of a turn in the terminal | Nothing. Use it for a desktop notice |
| `session_end` | When the session closes. `reason` is `exit`, `interrupt`, `limit` or `error` | Nothing |

## Configuration

Each hook is one `[[hooks.<event>]]` table. Hooks from every config file are joined: the ones in
`~/.umbra/config.toml` come first, then the project's `.umbra/config.toml`, then each `-c` file.

| Key | Default | Meaning |
|---|---|---|
| `name` | the event and its place in the list | The name messages and records use |
| `run` | required | A list such as `["node", "check.mjs"]` starts the program with no shell. A string runs in the bash tool's shell with no profile and no rc file |
| `tool` | every tool | A regular expression for the tool name, matched case insensitively against the whole name: `bash`, `edit`, or `mcp__<server>__<tool>`. `bash\|edit` matches both. For `post_tool_use`, a bash command that changed files also counts as an `edit`, so `tool = "edit"` runs after a command that wrote a file |
| `command` | every command | A regular expression searched for in the bash command |
| `paths` | every file | Globs for the files the call concerns: the `edit` path, or the files a command changed. A glob with no `/` matches the file name in any folder |
| `timeout` | `60` | Seconds before the hook is stopped. A hook that runs out of time is a hook error |
| `on_error` | `"warn"` | `"warn"` shows a notice and goes on. `"block"` treats a hook error as a block |
| `background` | `false` | Start the hook and do not wait for it. Its answer has no effect |
| `persistent` | `false` | Keep one process for the session. See [Persistent hooks](#persistent-hooks) |
| `when_changed` | `false` | For `stop`: run only when the turn changed a file |

A `post_tool_use` hook with `tool = "edit"` can run after a bash command. Its input then has
`tool_name` set to `bash` and `tool_input` set to the command, so the hook reads the files from
`tool_response.changed_files` instead of a path in `tool_input`. A `pre_tool_use` hook runs before
the command, when the changed files are not known, so a `pre_tool_use` hook that has to stop a write
made by a command needs `tool = "bash"` with `command`.

When two hooks of the same event match one call and have the same `run`, the program runs once.

Three settings in `[hooks]` apply to every hook:

| Setting | Default | Meaning |
|---|---|---|
| `hooks.enabled` | `true` | `false` turns every hook off. `--no-hooks` does the same for one run |
| `hooks.max_stop_blocks` | `3` | How many times in a row stop hooks may keep one turn open |
| `hooks.output_limit_chars` | `4000` | The most hook text one call or event adds for the model |

A list in `run` is started directly after its first item is found on `PATH`. On Windows a `.cmd`
or `.bat` program runs through `cmd /c`, and a `.ps1` program through `pwsh -NoProfile -File`.
When a session starts, Umbra checks that the first item of every list exists, and says so once if
it does not. On Windows it also says when `python` is the Microsoft Store stub, which opens the
Store instead of running Python.

## What a hook receives

One JSON object on stdin, followed by a newline. Every event has these fields:

```json
{
  "hook_event_name": "PreToolUse",
  "hook_name": "no push",
  "session_id": "1796255272501",
  "cwd": "C:\\work\\app",
  "project_dir": "C:\\work\\app",
  "transcript_path": "C:\\Users\\me\\.umbra\\trajectories\\1796255272501.traj.json",
  "run_mode": "terminal",
  "permission_mode": "confirm",
  "model": "local/qwen",
  "umbra_version": "1.1.0"
}
```

`hook_event_name` uses the names Claude Code uses, so a script written for Claude Code finds the
fields it expects. `run_mode` is `terminal`, `print` or `acp`. Paths are in the form the operating
system uses.

Each event adds its own fields:

| Event | Fields |
|---|---|
| `pre_tool_use` | `tool_name`, `tool_input`, `tool_call_id` |
| `post_tool_use` | The same three, and `tool_response` with `output`, `returncode`, `duration_ms`, `changed_files` and `timed_out` |
| `user_prompt_submit` | `prompt` |
| `session_start` | `source` |
| `pre_compact`, `post_compact` | `trigger`: `auto`, `manual` or `overflow` |
| `stop` | `stop_hook_active`, `blocks_so_far`, `changed_files`, `last_assistant_message` |
| `notification` | `message`, `kind` (`approval` or `turn_end`) |
| `session_end` | `reason` |

For bash, `tool_input` is `{"command": ..., "timeout": ...}`. For `edit` and MCP tools it is the
call's arguments.

The hook runs in the project folder with these environment variables:

| Variable | Value |
|---|---|
| `UMBRA_PROJECT_DIR` | The project folder |
| `UMBRA_HOOK_EVENT` | The event, such as `pre_tool_use` |
| `UMBRA_CHANGED_FILES` | The files the call or turn changed, separated by spaces and quoted for the shell. Only on events that concern files |
| `PYTHONUTF8` | `1`, so a Python hook on Windows reads and writes UTF-8 |

The variables of `environment.env` and the session variables every command gets are set too.

## What a hook answers

The exit code has the meanings Claude Code gives it:

| Exit code | Meaning |
|---|---|
| 0 | Success. Stdout is read as below |
| 2 | Block. Stderr is the reason. On `pre_tool_use` the call is denied, on `stop` the turn goes on, on `user_prompt_submit` the line is refused, on `post_tool_use` stderr is feedback for the model, under a line that says a check the project runs failed and the change does not meet the rules of the project yet |
| Any other code, a timeout, or a program that cannot start | A hook error. Umbra shows a notice with the first line of stderr that names an error, and the session goes on unless `on_error = "block"` |

When stdout is one JSON object, it is the hook's answer:

| Field | Events | Meaning |
|---|---|---|
| `decision` | `pre_tool_use`: `allow`, `deny`, `ask`. `stop`, `user_prompt_submit`, `post_tool_use`, `pre_compact`: `block` | The decision |
| `reason` | With a decision | The text the model gets for a deny or a block |
| `context` | Every event that adds text | Text for the model |
| `updated_input` | `pre_tool_use` | The tool input that runs instead |
| `updated_output` | `post_tool_use` | The output the model sees instead |
| `env` | `session_start` | Variables for later commands |
| `message` | Every event | Text shown to you and not to the model |
| `end_session` | Every event | `true` ends the session after this event |

Umbra also reads the answer Claude Code hooks print: `hookSpecificOutput` with
`permissionDecision`, `permissionDecisionReason`, `updatedInput` and `additionalContext`, and the
top level `continue` and `stopReason`. A field Umbra does not know, or a field of the wrong type,
gives a notice that names it.

Stdout that is not JSON is plain text. On `session_start`, `user_prompt_submit` and `post_compact`
it is text for the model. On other events it is only recorded. When text comes before a JSON
object on the last line, Umbra uses the last line and shows a notice.

## How the answers of several hooks are combined

- The matching hooks of one event start at the same time, and Umbra waits for all of them.
- On `pre_tool_use` a `deny` from any hook wins, then `ask`, then `allow`. `allow` skips the
  approval prompt for that call. `ask` shows the prompt in the terminal also in yolo mode. With
  `-t` and in an editor, `ask` follows the mode.
- When two hooks replace the input of one call, the first in configuration order wins and a notice
  says so.
- Text from several hooks is joined in configuration order, each part under its hook's name, and
  cut to `hooks.output_limit_chars` with the start and the end kept. The whole text is saved next
  to the session, and the cut text names the file.
- When a hook prints the same feedback it printed last time in this turn, the model gets one line
  that says the output is the same.
- When a `post_tool_use` hook changes a file the call had just written, as a formatter does, the
  model gets a line that names the file, so its next edit starts from the new content.

## The stop event

Stop hooks run when the model ends its turn with a reply and the finish check has nothing to ask.
A block sends the hook's feedback to the model as a new message and asks for another reply. The
turn ends anyway, with a notice, when stop hooks have kept it open `hooks.max_stop_blocks` times in
a row, or when a stop hook gives the same feedback twice in a row with no tool call between. The
step limit and the cost limit still apply.

This stop hook runs the tests and keeps the turn open while they fail:

```toml
[[hooks.stop]]
name = "tests"
when_changed = true
run = "cargo test --quiet 2>&1 >/dev/null || { echo 'cargo test fails; fix it before you finish' >&2; exit 2; }"
timeout = 300
```

## Project hooks need your approval

Hooks in `~/.umbra/config.toml`, in a `-c` file and on the command line run without asking. Hooks
in a project's `.umbra/config.toml` run only after you approve them, because anyone who can change
the project can change them.

- In the terminal, Umbra lists the project's hooks and asks once. `y` runs them and records the
  approval. Enter skips them for this session.
- With `-t` and in an editor there is nobody to ask. The hooks do not run, and a notice names the
  command that approves them.
- `umbra hooks trust` lists the project's hooks and records the approval.
- `--trust-project-hooks` runs them for one run and records nothing.

The approval is the SHA-256 of the project's hook definitions, kept in
`~/.umbra/trusted-hooks.json`. Any change to the definitions needs a new approval. During a
session, the `edit` tool does not change a file that defines the session's hooks, and a command
that changes one gives a notice. Changed hooks do not run until a new session.

## Persistent hooks

A hook with `persistent = true` starts one process the first time it matches and keeps it for the
session. Umbra writes one JSON line per event to its stdin and reads one JSON line from its stdout.
The answer line is the same object as above, and `"exit_code": 2` with a `reason` is a block. A
process that does not answer within `timeout` is stopped, and the next event starts a new one. The
process is stopped when the session closes.

Use a persistent hook for a check that is slow to start, such as one that loads a large program.

## Commands

| Command | What it does |
|---|---|
| `umbra hooks list` | Every hook Umbra would load for this folder: event, name, matcher, command, file, and whether it is trusted, approved or not approved |
| `umbra hooks test <event> [--tool T] [--command C] [--path P]` | Runs the hooks that match a sample input and prints what each received and answered. Project hooks run here without approval, because you asked for it |
| `umbra hooks trust` | Lists the project's hooks and records the approval |
| `umbra hooks log [session]` | The hook runs of the newest session, or the one named |
| `/hooks` | In a session: the hooks, with how many times they ran and failed |
| `--no-hooks` | Runs no hooks in this run |
| `--trust-project-hooks` | Runs the project's hooks in this run without asking |

## Records

Each hook run is recorded with the event, the hook, its file, how long it took, the exit code, the
decision, any warning, and the first 2,000 characters of stdout and stderr. The records are in the
`hooks` field of the message they belong to and in `<session>.traj.hooks.jsonl` in the sessions
folder.
