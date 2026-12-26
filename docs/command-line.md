# Command line

This page lists every command and option of `umbra`, how Umbra updates itself, the environment
variables Umbra reads and the exit codes. `umbra --help` and `umbra <command> --help` print the
same options from the program.

## The commands at a glance

```text
$ umbra --version
umbra 1.3.0

$ umbra --help
A small coding agent for the terminal and for editors that speak the Agent Client Protocol, modeled after mini-swe-agent

Usage: umbra [OPTIONS] [TASK_WORDS]...
       umbra <COMMAND>

Commands:
  run           Run a task (the default)
  skills        List the skills Umbra found and where
  instructions  List the instruction files Umbra loads, in prompt order
  commands      List the custom slash commands Umbra found
  mcp           List MCP servers, or turn one on or off for every session. With --connect, start them and list their tools
  config        Print the merged config, or read and change one setting
  models        List the models: the default, the named models and the known models
  ...
```

| Command | What it does |
|---|---|
| `umbra [options] <task>` | Runs a task. `umbra run` is the same. Words after the options are joined with spaces. A task that starts with `/name` runs that slash command or skill |
| `umbra prompt <task>` | Prints the system prompt and the first message the task would get, without running it. It takes the options for what Umbra loads and `--connect`, which starts the MCP servers so their tools appear. With no model set it renders for the replay provider. See [Prompt templates](templates.md) |
| `umbra instructions` | Lists the instruction files in prompt order, with sizes |
| `umbra skills` | Lists the skills and where each came from. See [Skills](skills.md) |
| `umbra commands` | Lists the slash commands and where each came from |
| `umbra mcp [--connect]` | Lists the MCP servers with `on` or `off` for each. `--connect` starts them and lists their tools. See [MCP](mcp.md) |
| `umbra mcp enable <name>`, `umbra mcp disable <name>` | Lets a server start in every session, or stops it, by changing `mcp.only` and `mcp.disabled`. `--project` changes the project's config file and `--cwd` names the folder. The command prints a note when a project file still turns the server off, and a running session keeps the servers it started |
| `umbra config` | Prints the merged configuration, and `umbra config list`, `get`, `set`, `unset` and `path` read and change one setting. See [umbra config](#umbra-config) |
| `umbra models` | Lists the default model, the named models and the known models |
| `umbra session <command>` | Controls a running session. See [umbra session](#umbra-session) |
| `umbra update [--check] [--version <v>]` | Checks for a newer release and installs it. See [Updates](#updates) |
| `umbra sessions [--cwd <folder>] [--all] [--json]` | Lists saved sessions, newest first. See [Sessions](sessions.md) |
| `umbra resume [id] [--all] [task]` | Opens the session picker, or resumes the session with that id or the start of its id. It takes the options of a run |
| `umbra export <session> [-o file]` | Writes a saved session as a trajectory JSON file in mini-swe-agent's format. `<session>` is an id, the start of an id, or a trajectory or journal path. Without `-o` the file goes next to the journal |
| `umbra acp` | Runs as an ACP agent on stdin and stdout, for an editor. See [Editors and ACP](acp.md) |
| `umbra setup` | Asks for a provider and model, checks that the model answers, and saves it. See [umbra setup](#umbra-setup) |
| `umbra hooks <command>` | Lists the hooks, runs them on a sample input, approves the project's hooks, or prints a session's hook runs. See [umbra hooks](#umbra-hooks) |
| `umbra memory <command>` | Inspects and manages memory between sessions. See [Memory](memory.md) |
| `umbra /remember <text>`, `umbra /forget <text>` | Saves or removes a memory note with no model call. With memory off they print `memory is off: set [memory] enabled = true to use /remember and /forget` |

The listing commands (`instructions`, `skills`, `commands`, `mcp`, `models`, `sessions` and
`config list`) take `--json`.

## Options for a run

These options belong to `umbra` and to `umbra resume`. The options that choose what Umbra loads
and which model it uses are also accepted by `umbra prompt`, `umbra acp`, `umbra mcp`, `umbra models`,
`umbra skills`, `umbra instructions` and `umbra commands`.

### What to run

| Option | Meaning |
|---|---|
| `<task>` | The task. Words after the options are joined with spaces |
| `-t, --task <task>` | The task as one argument |
| `-r, --resume [session]` | Continue a saved session: its id, the start of its id, or a trajectory or journal file. With no value, pick one of this folder's sessions. The session runs in its own folder and with its own model unless `--cwd` or `-m` is given |
| `--continue` | Continue the newest session in this folder |
| `--fork` | With `--resume` or `--continue`: continue a copy of the session and leave the old one as it was |
| `--at <n>` | With `--resume` and `--fork`: keep only the first n messages of the saved history. It fails without `--fork` |
| `-i, --image <file>` | Attach an image to the task. Repeatable. See [Images](images.md) |
| `--cwd <folder>` | Work in this folder. The default is the current folder |
| `--docker <image>` | Run every command in a new container from this image. See [Environment](environment.md) |
| `-c, --config <file>` | Another config file, TOML or mini-swe-agent YAML. Repeatable, and later files win |

### Model and mode

| Option | Meaning |
|---|---|
| `-m, --model <name>` | The model: `provider/model`, or a name from `[models.<name>]` |
| `--effort <level>` | How much the model thinks: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` or `default`. A level the model does not take is sent as the highest level it takes below that level, or as its lowest level above `none` when it takes none below. See [Thinking effort](effort.md) |
| `-y, --yolo` | Run commands without asking |
| `--mode <mode>` | The mode to start in: `confirm`, `yolo`, `human` or `refuse`. `refuse` needs no terminal. See [Modes](modes.md) |
| `--plan` | Plan the task first. Without a terminal, the plan approves itself once it is saved and the work follows in the same run. With `--resume`, the new message is added as a new request and Umbra plans again. See [Plan mode](plan-mode.md) |
| `--plan-only` | Plan the task and stop after the plan is saved. `umbra --resume <id> "<message>"` then approves the saved plan and carries it out, with the message as the approval. Conflicts with `--plan` |
| `--text` | Ask for actions in text instead of tool calls |
| `--finish <style>` | How a turn ends: `reply` or `submit` |

### Limits

| Option | Meaning |
|---|---|
| `-l, --cost-limit <dollars>` | Stop once the run has cost this much. 0 means no limit |
| `--step-limit <n>` | Stop after this many model calls. 0 means no limit |
| `--no-compact` | Never compact the history. See [Compaction](compaction.md) |
| `--context-window <tokens>` | The model's context window in tokens, for compaction. By default Umbra asks the server or uses a built in table |

### What Umbra loads

| Option | Meaning |
|---|---|
| `--no-mcp` | Start no MCP servers |
| `--mcp a,b` | Start only these MCP servers |
| `--no-memory` | Turn memory between sessions off for this run |
| `--no-skills` | Load no skills |
| `--no-instructions` | Load no instruction files |
| `--no-source <names>` | Ignore the files of one tool. Repeatable or comma separated. The names are `claude`, `codex`, `gemini`, `opencode`, `cursor`, `copilot`, `windsurf`, `cline`, `agents`, `vscode`, `claude_desktop` and `umbra`. Another name fails with `unknown source '<name>'` |
| `--no-hooks` | Run no hooks. See [Hooks](hooks.md) |
| `--agents` | Offer the `task` tool for this run, as if `agents.enabled` were true. See [Sub agents](sub-agents.md) |
| `--no-agents` | Do not offer the `task` tool for this run |
| `--trust-project-hooks` | Run the hooks of the project's `.umbra/config.toml` without asking, and record no approval |

### Output and display

| Option | Meaning |
|---|---|
| `-o, --output <file>` | Write the trajectory JSON to this file at each turn end. Without it Umbra writes only the session journal |
| `-q, --quiet` | Print only the final answer and errors |
| `--exit-immediately` | Exit when the turn ends instead of waiting for the next message |
| `--keep-open` | Never end the run because of an empty line. See [Keep open](#keep-open) |
| `--no-fullscreen` | Print inline below the shell prompt instead of opening the fullscreen view |
| `--no-mouse` | Do not turn on mouse reporting in the fullscreen view |
| `--no-status-bar` | Do not draw the status bar |
| `--verbose` | Print every detail: step costs, whole command outputs, full format errors and every compaction attempt |

`umbra -q -t "<question>" --exit-immediately` prints only the answer, the way `claude -p` does.
With `-q`, a run that Ctrl+C interrupted prints `umbra: interrupted. Resume with: umbra --resume <id>`
on stderr.

When a run ends, Umbra prints one line that says where the run was saved. It is `  trajectory <path>`
when a trajectory JSON file exists and is at least as new as the journal, and `  session <path>` with
the journal path otherwise.

## Keep open

`--keep-open` is for a session that another program types into, such as a task board that writes
to the terminal. A stray empty line from that program must not end the agent. The setting
`keep_open` in [Configuration](configuration.md) does the same for every run.

Without `--keep-open`, an empty line at the task prompt ends the run with the error
`no task given`. With `--keep-open`, Umbra asks again. This run typed an empty line, another empty
line, a task, and then an empty line at the follow up prompt:

```text
$ printf '\n\nhello\n\n' | umbra --keep-open -m replay/second.json -y --no-mcp
  What do you want to do?
❯ 
  What do you want to do?
❯ 
  What do you want to do?
❯ 
● Now running on the second model.

  Type a follow up task
❯   session /home/you/.umbra/trajectories/1796594169448.traj.journal.jsonl
```

| Where | What happens |
|---|---|
| The task prompt, with an empty line or Ctrl+C | Umbra asks again |
| The follow up prompt, with an empty line or Ctrl+C | Umbra asks again. The hint reads `  Type a follow up task` in place of `  Type a follow up task, or press Enter to quit` |
| The comment prompt after a first Ctrl+C, with a second Ctrl+C | Umbra sends "Temporary interruption caught." to the model and carries on. [Interrupting a run](interrupting.md) explains the prompt |

Three things still end a run with `--keep-open`: the end of the input, `/q` at the comment
prompt, and `/quit` at the first prompt. `/quit` at the first prompt fails with exit code 2 and
`no task given`, because no task was ever given.

The follow up prompt appears only when stdin is a terminal. To type into Umbra through a pipe,
set `UMBRA_FORCE_INTERACTIVE=1`, which makes a pipe count as a terminal. [Sessions](sessions.md)
describes how another program can type into a session.

## umbra config

`umbra config` reads and changes any setting in [Configuration](configuration.md). It uses the
same parser and file writer as the `/config` modal, and it keeps the comments in the file.

```text
$ umbra config get compaction.trigger_ratio
0.8

$ umbra config list compaction
compaction.enabled                     true                     default  Compact the history when it nears the context window.
compaction.context_window              0                        default  Tokens. 0 asks the provider, then a built in table.
compaction.trigger_ratio               80%                      default  Compact when the request passes this share of the window.
compaction.target_ratio                60%                      default  A mask pass that leaves more than this share is followed by a summary.
...
```

| Command | What it does |
|---|---|
| `umbra config` | Prints the merged config after the command line options, so `umbra config -m local/qwen` shows that model. A provider's `api_key` prints as `(set)` |
| `umbra config list [prefix]` | Every setting with its value, the file it comes from (`default`, `user` or `project`) and what it does. Each provider, named model and MCP server in the config files is listed under its own name. `--json` prints a list of objects with the keys `key`, `value`, `from` and `help` |
| `umbra config get <key>` | One value as it is stored. A percent setting prints as a share, such as `0.7` |
| `umbra config set <key> <value>` | Sets a value in `~/.umbra/config.toml` |
| `umbra config unset <key>` | Removes the key, so the default or another file applies. A section that the removal leaves empty, such as `[models.<name>]`, is removed too |
| `umbra config path` | Prints the file that `set` and `unset` change |

`--project` makes `list`, `get`, `set`, `unset` and `path` use `<project>/.umbra/config.toml`, and
`--cwd <folder>` names the folder that decides the project. A change applies to sessions that start
afterward. [umbra session](#umbra-session) changes a session that is running.

### How a value is written

| Kind of setting | What `set` accepts |
|---|---|
| A toggle | `true` or `false` |
| A number | A whole number or a decimal, as the setting needs |
| A share of the window | `0` to `100`, with or without `%`. `70` and `70%` both store `0.7`. `list` shows `70%` |
| A choice | One of the words the setting lists |
| A list | Words separated by commas, such as `ls, git status` |
| A table | `k=v, k=v` |
| A secret such as `providers.<name>.api_key` | The key. `list` and `get` print eight dots and the last four characters, or only dots for a key of eight characters or fewer |
| A key that is not a setting | Written as JSON when the value parses as JSON, and as text otherwise |

A value of the wrong kind is refused, and a change that would leave an invalid config is
undone. `set` prints one line, and `unset` prints one line too:

```text
$ umbra config set compaction.trigger_ratio 70 --project
compaction.trigger_ratio = 0.7 in /home/you/project/.umbra/config.toml

$ umbra config unset compaction.trigger_ratio --project
compaction.trigger_ratio removed from /home/you/project/.umbra/config.toml

$ umbra config set step_limit abc
umbra: step_limit: Enter a whole number.

$ umbra config set mode fast
umbra: mode: Choose one of: confirm, yolo, human, refuse.

$ umbra config set models.opus.provider desktop
umbra: no provider named desktop. Choose one of: anthropic, local, ollama, openai, openrouter, replay

$ umbra config get nothing.here
umbra: nothing.here is not a setting. `umbra config list` lists them
```

The last command exits with code 2. `models.<name>.provider` takes the name of a provider that the
config files define.

## umbra session

`umbra session` changes a session that is running in a terminal. A command that the agent runs
reaches its own session, so you can ask the agent to switch its own model or mode. From another
terminal, name the session with `--session <id>`, where the id can be the start of the id.

| Command | What it does |
|---|---|
| `umbra session status` | Prints the lines `session`, `folder`, `model`, `effort`, `mode` and `mcp`. `--json` prints the same as JSON |
| `umbra session list` | Lists the running sessions as `id`, `model`, `mode` and `folder` |
| `umbra session model <name>` | Switches the model from the next model call. A name from `[models]` or a `provider/model` |
| `umbra session mode <mode>` | Switches the mode to `confirm`, `yolo`, `human` or `refuse` |
| `umbra session effort <level>` | Sets the effort level from the next model call, or `default` for the provider's own setting. The command checks only that the level is a valid word and prints `sent:`. The running session checks it against the model and shows a warning if it refuses it |
| `umbra session mcp <on\|off> <name>` | Turns an MCP server on or off in this session only |
| `umbra session compact [focus]` | Summarizes the history before the next model call, keeping what the `focus` words ask for |
| `umbra session quit` | Ends the session after the current step |

This run asked the agent to switch models. The agent ran `umbra session` through the `UMBRA_BIN`
variable that Umbra sets for each command:

```text
$ umbra -m first -y --no-mcp --exit-immediately "switch models"
❯ switch models

● I will check the session, then switch models.
  $ "$UMBRA_BIN" session status && "$UMBRA_BIN" session model second
  ⎿  session  1796594084792
     folder   /home/you/project
     model    first
     effort   default
     mode     yolo
     mcp      none
     sent: the model changes to second from the next model call

● Now running on the second model.
  session /home/you/.umbra/trajectories/1796594084792.traj.journal.jsonl
```

While a terminal session runs it keeps `~/.umbra/control/<session id>/`. Each command the agent runs
gets `UMBRA_CONTROL_DIR`, `UMBRA_SESSION_ID` and `UMBRA_BIN` in its environment, which is how
`umbra session` finds its own session. An ACP session has no control folder, because one ACP
process serves many sessions. [Architecture](architecture.md) explains how a request reaches the
session. Outside a session the commands fail:

```text
$ umbra session status
umbra: no Umbra session is running
```

## umbra setup

`umbra setup` chooses a model and saves it as `model` in `~/.umbra/config.toml`. It asks which of
five providers to use, then the model name, then checks that the model answers. It needs a terminal
unless `-m` is given.

| Option | Meaning |
|---|---|
| `-m, --model <provider/model>` | Use this model and ask nothing |
| `--no-test` | Save the model without sending the test request |
| `--check-only` | Test the model given with `-m` and save nothing. It needs `-m` and cannot be combined with `--no-test` |

The two prompts read `Number [1]:` and `Model name [<default>]:`. The defaults are
`claude-sonnet-5-5` for anthropic, `gpt-5` for openai, `anthropic/claude-sonnet-5-5` for
openrouter, `local-model` for local and `llama3.3` for ollama.

If the provider's key variable is not set and there is no Claude Code login, Umbra asks you to
paste a key and saves it as plain text in `providers.<name>.api_key`. With a Claude Code login it
prints `Found your Claude Code login; Umbra will use it.` and asks for nothing.

The test prints one line for each step. This run used the replay provider, which needs no key and
no network:

```text
$ umbra setup --check-only -m replay/second.json
Testing replay/second.json...
  [ok]     credentials: no credential needed
  [ok]     reachability: skipped
  [ok]     completion: answered in 0.0 s: ...
```

Umbra saves `model` only after the test passes, and then prints `Saved model = "..." in <file>`.
`umbra setup` rewrites the file and keeps the other settings, but it does not keep comments.
`umbra config set` keeps them.

| Result | Exit code |
|---|---|
| Saved, or the check passed | 0 |
| No credential: `Umbra cannot use <model> yet: ...` | 1 |
| The test failed: `Not saved: <model> did not pass the test, so the default model is unchanged. Pass --no-test ...` | 1 |
| No terminal and no `-m`: `setup needs a terminal to ask in. Pass --model provider/model instead` | 2 |

## umbra hooks

`umbra hooks` works on the hooks Umbra would load for the current folder. `--cwd <folder>` names
another folder, and `-c <file>` adds a config file. [Hooks](hooks.md) explains each command.

| Command | What it does |
|---|---|
| `umbra hooks list` | Every hook for this folder: event, name, matcher, command, the file it is in, and whether it is trusted, approved or not approved |
| `umbra hooks test <event> [--tool T] [--command C] [--path P]` | Runs the hooks that match a sample input, with no model, and prints what each hook received and answered. `--path` can be repeated |
| `umbra hooks trust` | Lists the project's hooks and records your approval of them |
| `umbra hooks log [session]` | The hook runs of the newest session, or of the session with that id |

## umbra memory

`umbra memory` has these commands. Each takes `--cwd <folder>`, `-c <file>` and `--json`.
[Memory](memory.md) explains them.

| Command | What it does |
|---|---|
| `status` | Whether memory is on, whether the store opens and why not, whether it is encrypted, and how it is searched |
| `stats` | The size and counts of the store |
| `list [--all]` | The notes for this project, or for every project |
| `show <id>` | One note |
| `search <query> [--all] [--limit <n>] [--min-confidence <x>]` | Searches the store |
| `block <message>` | Prints the memory block that a message would get |
| `remember <text> [--kind <kind>] [--global]` | Saves a note. `-` as the text reads the note from standard input |
| `delete <id>` | Deletes one note for good. An id that does not exist exits with an error |
| `forget <id> [--session]` | Removes a note, or with `--session` every note of a session |
| `reindex` | Indexes sessions again |
| `extract [--mark-done]` | Writes candidate notes from sessions |
| `export [-o <file>]` | Writes the store as a file |
| `import <file>` | Reads a file written by `export` |

## Updates

Umbra tells you when a newer release exists and installs it from inside the session. Each piece is
described here once.

### The prompt

An interactive fullscreen session checks for a newer release in a background thread when it starts.
It checks at most once every `updates.interval_hours` hours, which is 24 by default.
`updates.check = false` and `UMBRA_UPDATE_CHECK=0` turn the check off.

When a newer release exists, Umbra draws this prompt:

```text
▲ Umbra 1.4.0 is available. You have 1.3.0.
```

The prompt offers three choices:

| Choice | What it does |
|---|---|
| Install and restart | Runs `/update` in the session |
| Remind me tomorrow | Hides the prompt for 24 hours. Esc does the same |
| Skip this version | Hides the prompt until a newer release than this one exists |

`~/.umbra/update.json` keeps the state of the check:

```json
{"checked_at": 1796594200, "latest": "1.3.0", "skipped": "", "remind_after": 0}
```

`checked_at` is the time of the last check in seconds since 1970. `latest` is the newest version
found. `skipped` is the version you chose to skip. `remind_after` is the time before which Umbra
does not ask again.

### umbra update

| Command | What it does |
|---|---|
| `umbra update --check` | Says whether a newer release exists |
| `umbra update` | Installs the newest release |
| `umbra update --version <v>` | Installs that version, even when it is older than the one you have |

```text
$ umbra update --check
umbra 1.3.0 is the newest release
```

When a newer release exists, the same command prints:

```text
umbra 1.4.0 is available. You have 1.3.0. Run `umbra update` to install it.
```

### What an install does

1. Reads the release on GitHub: the newest one, or the tag `v<version>`.
2. Downloads `umbra-<target>.tar.gz` (a `.zip` on Windows) and `SHA256SUMS`.
3. Checks the SHA-256 of the download against `SHA256SUMS`.
4. Unpacks the download with the system `tar` into a `.umbra-update-<pid>` folder next to the
   program.
5. Runs the new program with `--version` and requires the version it expects.
6. Replaces the program.

A failed step leaves the old program in place. Releases exist for macOS and Linux and Windows on
`x86_64` and `aarch64`. Another machine fails with `there is no Umbra release for <os> on <arch>`.

On macOS and Linux the new program is renamed over the old one. On Windows a running program
cannot be replaced, so Umbra renames the running `umbra.exe` to `umbra.exe.old`, puts the new
program in its place, and removes `umbra.exe.old` the next time Umbra starts.

A program installed with Homebrew, which has `/Cellar/` or `/homebrew/` in its path, is updated by
`brew upgrade black-rainbow-labs/umbra/umbra`. `--version` is ignored for it.

### The restart

After a successful `/update` in a session, Umbra starts the new program in the same session. It
runs `umbra --resume <id>` with the options of the run you were in. On macOS and Linux the new
program replaces the old process. On Windows it starts as a child process. The history is
the session's history, so the conversation continues.

## Environment variables

### Variables Umbra reads

| Variable | What it does |
|---|---|
| `UMBRA_MODEL` | The model when no `-m` option and no `model` setting names one |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` | The Claude credential. See [Models and credentials](providers.md) |
| `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `LOCAL_API_KEY`, `OLLAMA_API_KEY` | The key for each built in provider. A provider's `api_key_env` names another variable |
| `UMBRA_FULLSCREEN=0` | Print inline instead of opening the fullscreen view |
| `UMBRA_MOUSE=0`, `UMBRA_MOUSE=1` | Turn mouse reporting off, or on in a classic Windows console |
| `UMBRA_STATUS_BAR=0`, `UMBRA_STATUS_BAR=1` | Turn the status bar off, or draw it into a pipe |
| `UMBRA_BANNER=0`, `UMBRA_BANNER=1` | Leave the header out, or draw it into a pipe |
| `UMBRA_BANNER_ANIMATION=0` | Show the finished logo at once |
| `UMBRA_UPDATE_CHECK=0` | Turn the update check off |
| `UMBRA_MEMORY=0` | Turn memory between sessions off, the same as `--no-memory` |
| `UMBRA_MEMORY_KEY` | The encryption key of the memory store. `memory.key_env` names another variable. Umbra removes it from its environment when it starts. See [Encrypting the store](memory.md#encrypting-the-store) |
| `UMBRA_TELEMETRY` | `off`, `0`, `false` or `no` turns the anonymous usage statistics off. `on`, `1`, `true` or `yes` turns them on. `debug` turns them on with a copy of every request. See [Usage statistics and privacy](privacy.md) |
| `UMBRA_TELEMETRY_URL` | Send the usage statistics to this address in place of the default |
| `CI` | Any value except empty, `0` or `false` turns the usage statistics off |
| `UMBRA_EVAL` | Any value turns the usage statistics off, because the run is an evaluation |
| `UMBRA_FORCE_INTERACTIVE=1` | Treat a piped stdin as a terminal, so a script can type into Umbra's prompts |
| `UMBRA_HOME_OVERRIDE` | Use this folder as the home folder, for `~/.umbra` and every other tool's files. The tests and the examples in these pages use it |
| `UMBRA_REPLAY_RECORD=<file>` | With the replay provider, add every request to the file as one JSON line |
| `UMBRA_RETRY_BASE_MS` | The first wait, in milliseconds, before a failed model call is tried again. The default is 4000. Each later wait doubles, up to 60 seconds |
| `UMBRA_TICK_MS` | Milliseconds between redraws of the status bar. The default is 100 and 0 turns the redraw off |
| `CODEX_HOME` | Where Codex keeps its files, read the way Codex reads it |
| `NO_COLOR` | Any value turns colors off |
| `COLORTERM` | `truecolor` or `24bit` turns on 24 bit colors |
| `WT_SESSION` | Set by Windows Terminal. Turns on 24 bit colors |
| `TERM`, `TERM_PROGRAM` | `TERM=dumb` gives the inline view with no status bar. `TERM_PROGRAM=iTerm.app` is recognized as iTerm |
| `COLUMNS` | The terminal width, when the terminal does not report it |
| `HOME`, `USERPROFILE` | The home folder, on macOS and Linux and on Windows |
| `PATH`, `PATHEXT` | Where Umbra finds the programs it runs, such as `bash`, `docker` and `tar` |

`environment.forward_env` in [Configuration](configuration.md) copies the host variables you name
into a Docker container.

### Variables Umbra sets

| Variable | Where | Holds |
|---|---|---|
| `UMBRA_CONTROL_DIR`, `UMBRA_SESSION_ID`, `UMBRA_BIN` | Every command the agent runs | The session's control folder, its id and the path of the `umbra` program. `umbra session` uses them |
| `UMBRA_HOOK_EVENT` | Every hook | The event, such as `pre_tool_use` |
| `UMBRA_PROJECT_DIR` | Every hook | The project folder |
| `UMBRA_CHANGED_FILES` | A hook that runs after files changed | The changed files |

### Variables for the install scripts

`install.sh` and `install.ps1` read two variables. [Getting started](getting-started.md) shows the
install commands.

| Variable | What it does |
|---|---|
| `UMBRA_VERSION` | The version to install. The newest release is the default |
| `UMBRA_INSTALL_DIR` | The folder to install into. The default is `~/.local/bin` on macOS and Linux and `%LOCALAPPDATA%\Programs\umbra` on Windows |

### Variables for tests and development

These exist for the test suite and for people who work on Umbra. They are not part of the stable
interface.

| Variable | What it does |
|---|---|
| `UMBRA_FORCE_FULLSCREEN=1` | Open the fullscreen view over pipes |
| `UMBRA_CLIPBOARD_FILE` | Write copied text to this file |
| `UMBRA_MEMORY_NOW` | The time, in seconds since 1970, that memory uses for the day a session is filed under |
| `UMBRA_JOURNAL_SAMPLE` | A real journal file that one test rewrites in the current format |
| `UMBRA_TEST_CRASH` | Makes Umbra panic once usage statistics have started, to test the crash report |
| `UMBRA_TEST_PANIC` | Makes Umbra panic when the prompt receives this text |
| `UMBRA_TEST_UPDATE_URL`, `UMBRA_TEST_USAGE_URL` | Replace the address of the release check and of the usage poll |
| `UMBRA_UPDATE_TARGET` | The file that `umbra update` replaces, in place of the running program |
| `UPDATE_GOLDEN=1` | Rewrite the expected files of the Markdown and diagram tests |

## Exit codes

| Code | When |
|---|---|
| 0 | The run ended with `Replied` or `Submitted`, or a listing or settings command succeeded |
| 1 | The run ended with any other status: `LimitsExceeded` (a step, cost or time limit), `TimeExceeded`, `RepeatedFormatError`, `ModelError`, `UserQuit`, `HookBlocked` or `HookEnded`. A failed `umbra setup` also exits 1 |
| 2 | Umbra could not start the command. The reason is printed on stderr after `umbra:`. The causes are a bad option, no model set, a config file that cannot be read, a key that is not a setting, confirm mode with no terminal, no task given, `umbra resume` with no id and no terminal, and `--fork` without `--resume` or `--continue` |
| 130 | The run was interrupted with Ctrl+C and then ended |

[How it works](how-it-works.md) explains each exit status. These are the messages for the
causes of exit code 2 that a script meets most often:

```text
umbra: no task given. Pass it as an argument or with -t
umbra: no model set. Run `umbra setup` ...
umbra: stdin is not a terminal, so Umbra cannot ask before running commands. Pass --yolo ... or --mode refuse ...
umbra: --fork needs --resume or --continue
umbra: no saved session in <folder>. `umbra sessions --all` lists every folder's sessions
```
