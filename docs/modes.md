# Modes: confirm, yolo, human and refuse

This page explains who decides whether a command runs. It covers the four modes, how to refuse a command, which commands run without asking, how to change the mode during a session, and the step and cost limits that end a run.

```bash
umbra "fix the failing test"             # confirm mode: Umbra asks before each command
umbra -y "fix the failing test"          # yolo mode: commands run without asking
umbra --mode refuse "what does cart.py do?"   # refuse mode: no command runs
```

| Mode | How to choose it | What happens |
|---|---|---|
| Confirm | The default | Umbra shows each command and waits. Press Enter to run it, or type a reason to refuse it. The reason is sent to the model |
| Yolo | `-y` or `--yolo` | Commands run without asking. Use it in a container (`--docker <image>`) or in a checkout you can throw away |
| Human | `--mode human` | You type the commands. The model is not called until you switch back with `/c` or `/y`, and then it sees every command you ran |
| Refuse | `--mode refuse` | Commands are refused without asking, and the model is told so. Needs no terminal |

`mode = "yolo"` in `~/.umbra/config.toml` sets the mode every session starts in. This includes every session that an editor starts over [ACP](acp.md) without passing `--mode`. `umbra config get mode` shows the value. [Configuration](configuration.md) explains where the setting goes.

Plan mode, which writes a plan before any file changes, is on its own page: [Plan mode](plan-mode.md).

When `environment.workspace_guard` is `block` or `ask`, the workspace guard also refuses, in every mode, a command that names a path outside the working directory. It is off by default. [Where commands run](environment.md#the-workspace-guard) describes that check.

## Confirm mode

```text
● I will read the file.
  $ cat cart.py
Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not:
```

The command waits on the input line. In the fullscreen view the whole command is shown above the input line. What you type decides what happens:

| You type | What happens |
|---|---|
| Enter | The command runs in the session's shell, and the model gets its output |
| A reason, then Enter | The command does not run. The model is told it was refused, with your reason, and tries again |
| `/y` | Switches to yolo mode and runs this command |
| `/u` | Switches to human mode. This command does not run, and the model is told Umbra is switching to human mode |
| `/h` | Prints the help for these short commands |
| Ctrl+C | The command does not run. Umbra asks for a comment. See [Ctrl+C and steering](interrupting.md) |

`/c` is not a command at this prompt. Umbra sends it to the model as a reason, because the session is already in confirm mode.

A reply that asks for several commands asks once for all of them.

Every action that is not a shell command matching `whitelist_actions` asks in confirm mode. This includes every MCP tool call and the built in edit tool. The prompt shows an MCP call as `→ server.tool <arguments>`, with the arguments in full.

## Refusing a command

Type the reason at the confirm prompt and press Enter. The command does not run, and the model receives this text as the command's result:

```text
Commands not executed. The user rejected your commands with the following message: <your reason>
```

The model reads the reason and usually asks for a different command. A reason such as `use pytest, not unittest` or `do not touch the tests folder` changes what it does next. Other things can refuse a command too:

- The workspace guard, when it is turned on, refuses a command that names a path outside the working directory. See [Where commands run](environment.md#the-workspace-guard).
- A `pre_tool_use` hook can deny a call. See [Hooks](hooks.md).
- Refuse mode refuses every command that is not on `whitelist_actions`.

## Commands that run without asking

`whitelist_actions` is a list of regular expressions matched at the start of a command. A command that matches runs without asking in confirm mode.

```toml
whitelist_actions = ["ls", "cat ", "git (status|diff|log)", "python -m pytest"]
```

A reply runs without asking only when every command in it matches. A regular expression that does not parse is dropped without a message. The list matches shell commands only, so an MCP call always asks.

In an editor, **Always allow** on a permission request adds the program, or the MCP tool, for the rest of that session. See [Editors and ACP](acp.md).

## Yolo mode

```bash
umbra -y "run the tests and fix what fails"
```

Every command runs as soon as the model asks for it. The command is still shown in the transcript with its output, and Ctrl+C still stops it.

Without a terminal on stdin, as in a script or a pipe, Umbra refuses to start in confirm mode, so it never waits for an answer nobody can give:

```text
umbra: stdin is not a terminal, so Umbra cannot ask before running commands. Pass --yolo to run without asking, or --mode refuse to refuse every command
```

## Refuse mode

Refuse mode runs no command and changes no file, and it never asks. A command on `whitelist_actions`, or one an editor allowed with **Always allow**, still runs. Every other command is refused, and the model gets this message instead of its output:

```text
Commands not executed. Umbra is in refuse mode, so it runs no command and changes no file. Answer from what you already know, and say which command you would have run and why.
```

Refuse mode needs no terminal, so a script can ask a question without letting the model run anything. This run used a scripted model that asks for `ls`:

```text
$ umbra -m replay/refuse.json --mode refuse -t "what files are here?" < /dev/null
❯ what files are here?

● I will list the files.
  $ ls

● I would have run ls to list the files in the folder.
```

An editor offers refuse mode as the mode `refuse`, and `umbra acp --mode refuse` starts every session in it.

## Human mode

```bash
umbra --mode human "set up the project"
```

In human mode the input line takes shell commands, and the model is not called. The prompt reads:

```text
command (/c confirm mode, /y yolo mode, /q quit):
```

Each command you type runs the way a model's command would, with the same working directory, shell and workspace guard. Its output joins the conversation. `/c` gives control back to the model in confirm mode, and `/y` gives it back in yolo mode. The model then sees every command you ran and its output. `/q` ends the session, and `/h` prints these commands.

## Switching mode during a session

| How | Where |
|---|---|
| `/mode`, or `/mode confirm`, `/mode yolo`, `/mode human`, `/mode refuse` | The input line. `/mode` with no word opens a picker in the fullscreen view |
| `/y`, `/u`, `/c` | The prompts in the next table |
| `umbra session mode yolo` | A command the agent runs, or another terminal with `--session <id>`. For example, `umbra session mode human --session 1794185509287`. See [Command line](command-line.md) |
| The editor's mode picker | ACP offers `confirm`, `yolo`, `refuse` and `plan`. A configured `mode = "human"` starts an editor session in confirm mode |

The short commands that each prompt accepts:

| Prompt | Commands |
|---|---|
| The confirm prompt | `/y`, `/u`, `/h` |
| The human mode prompt | `/c`, `/y`, `/q`, `/h` |
| The comment prompt after Ctrl+C | `/y`, `/c`, `/u`, `/q`, `/h`, `/compact`. See [Ctrl+C and steering](interrupting.md) |

The header's `mode` row always shows the current mode.

## Hooks and approval

A `pre_tool_use` hook runs before the approval prompt. It can deny a call, or allow it so that no prompt is shown. [Hooks](hooks.md) describes how a hook's answer combines with each mode.

## Limits

Every run can have a step limit, a cost limit and a time limit. 0 means no limit, and all three are 0 by default. Umbra checks them before each model call.

| Setting | Flag | What it counts |
|---|---|---|
| `step_limit` | `--step-limit <n>` | Model calls since the run started, follow up tasks included. A resumed session counts from the resume |
| `cost_limit` | `-l <dollars>` | Dollars spent since the run started, with the same rule |
| `wall_time_limit_seconds` | none | Seconds since the run started |

In an editor session, each prompt the editor sends starts the count again.

The settings `environment.timeout` and `environment.max_timeout` limit one command and are described in [Where commands run](environment.md#timeouts). [Configuration](configuration.md) lists every setting.

When the step limit or the cost limit is reached in a terminal, Umbra asks for new limits instead of ending the run:

```text
Limit reached (steps 1, cost $0.00). New limits as `steps,cost` (0 means none), or Enter to stop:
```

This prompt came from a run with `--step-limit 1`. The numbers in it are the limits now in force. Type two numbers separated by a comma, such as `50,5`. The run carries on with a limit of 50 model calls and 5 dollars, both counted from the start of the run. Enter, or anything that is not two numbers, ends the run. Without a terminal, the run ends at once.

A run that ends at a limit prints `✖ Stopped: the step or cost limit was reached` and has the exit status `LimitsExceeded`. The time limit never asks. It prints `✖ Stopped: the time limit was reached` and has the exit status `TimeExceeded`. [Command line](command-line.md) lists the exit codes.

## Where to go next

- [Where commands run](environment.md): the local shell, Docker, the workspace guard and timeouts.
- [Ctrl+C and steering](interrupting.md): stop a command and send a comment.
- [Plan mode](plan-mode.md): write a plan before any file changes, and carry it out after you approve it.
- [Hooks](hooks.md): run your own program before or after a tool call.
