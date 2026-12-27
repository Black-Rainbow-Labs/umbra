# Configuration

Umbra runs with no configuration file. This page says where settings come from and which one wins,
shows a file you can copy, and lists every setting with its type and default.

## Where settings come from

Umbra reads the sources below in this order. A later source overrides an earlier one.

```mermaid
flowchart LR
    A[Defaults built into Umbra] --> B[~/.umbra/config.toml] --> C[project/.umbra/config.toml] --> D[each -c file, in order] --> E[command line options]
```

| Source | What it is |
|---|---|
| Defaults | The values in this page's tables. An empty config file is a valid config |
| `~/.umbra/config.toml` | Your settings for every project |
| `<project>/.umbra/config.toml` | Settings for one project. The project folder is the nearest folder at or above the working folder that holds `.git`. With no `.git` folder, it is the working folder |
| `-c <file>` or `--config <file>` | Extra files, in the order given. A file is TOML, or a mini-swe-agent YAML config |
| Command line options | `-m`, `--mode`, `--no-mcp` and the other options in [Command line](command-line.md) |

`UMBRA_MODEL` sets `model` only when no file and no `-m` option sets it. The other environment
variables are in [Command line](command-line.md#environment-variables).

`umbra config` prints the merged result. `umbra config list` shows each setting with the file it
comes from.

### How files combine

- A table merges with the same table in an earlier file, key by key. A `[environment.env]` table in
  your file adds variables to the six that Umbra sets by default.
- Every other value replaces the earlier value as a whole. A `whitelist_actions` list in the project
  file replaces the whole list from `~/.umbra/config.toml`.
- Hook lists are the one exception. The hooks of every file are joined: `~/.umbra/config.toml`
  first, then the project file, then each `-c` file. Only TOML files define hooks. [Hooks](hooks.md)
  explains how Umbra trusts the hooks of a project file.
- `models` can be a list of `provider/model` strings or a set of `[models.<name>]` tables, and one
  file cannot hold both. A list in a later file replaces the tables of an earlier file. Tables with
  different names merge.
- A key that Umbra does not know is ignored. A misspelled key has no effect, so check a new key
  with `umbra config list`. A value of the wrong type, or a file that is not valid TOML, stops
  Umbra with a message that names the file.

### mini-swe-agent YAML files

A `-c` file that ends in `.yaml` or `.yml` is read as a mini-swe-agent config, so its prompts and
limits work unchanged. Umbra maps these keys and ignores the rest:

| In the YAML file | Becomes |
|---|---|
| `agent`: `step_limit`, `cost_limit`, `wall_time_limit_seconds`, `max_consecutive_format_errors`, `mode`, `confirm_exit`, `whitelist_actions` | The setting of the same name |
| `agent.system_template`, `agent.instance_template` | `templates.system`, `templates.instance` |
| `model.observation_template`, `model.format_error_template`, `model.action_regex` | `templates.observation`, `templates.format_error`, `templates.action_regex` |
| `model.model_class` | `action_format = "text"` when the class name contains `textbased`, otherwise `tools` |
| `environment`: `cwd`, `timeout`, `env`, `image`, `forward_env`, `run_args` | The setting of the same name under `[environment]` |
| `environment.interpreter`, `environment.executable` | `environment.shell`, `environment.docker_executable` |
| `environment.environment_class` | `environment.kind` |
| (any YAML file) | `finish = "submit"`, because the templates of mini-swe-agent end a run with the submit command |

## A starter file

Copy this to `~/.umbra/config.toml` and change what you need. Every key is optional.

```toml
# ~/.umbra/config.toml
model = "anthropic/claude-sonnet-5-5"
mode = "confirm"
cost_limit = 5
whitelist_actions = ["ls", "cat ", "git (status|diff|log)"]

[environment]
timeout = 300

[compaction]
trigger_ratio = 0.7
```

`umbra config list` shows what Umbra read:

```text
$ umbra config list
model                                  anthropic/claude-sonnet-5-5 user     The provider/model used when none is chosen on the command line.
...
mode                                   confirm                  user     confirm asks before actions, yolo runs everything, human types the commands, refuse refuses every command without asking.
cost_limit                             5.0                      user     Stop after this many dollars. 0 means no limit.
whitelist_actions                      ls, cat , git (status|diff|log) user     Regexes. A command that starts with a match runs without asking.
```

The file sets `model`, `mode`, `cost_limit` and `whitelist_actions`, plus `environment.timeout`
and `compaction.trigger_ratio` further down the list. Each of them reads `user` in the third column,
which means `~/.umbra/config.toml` set it.

## A complete file

This file sets every section. The values are the defaults, except where a comment says a value is
unset by default, and except the names and addresses that only an example can give. The file loads
with `umbra config`.

```toml
# ~/.umbra/config.toml

# Agent: the keys at the top of the file
model = "opus"                         # provider/model, or a name from [models.<name>]
effort = ""                            # none, minimal, low, medium, high, xhigh or max; empty sends nothing
mode = "confirm"                       # confirm, yolo, human or refuse
action_format = "tools"                # tools or text
finish = "reply"                       # reply or submit
step_limit = 0                         # model calls; 0 means no limit
cost_limit = 0                         # dollars; 0 means no limit
wall_time_limit_seconds = 0            # seconds; 0 means no limit
max_consecutive_format_errors = 3
confirm_exit = true                    # ask for a follow up task when the agent finishes
keep_open = false                      # an empty line at a prompt asks again instead of ending the run
whitelist_actions = ["ls", "cat ", "git (status|diff|log)"]   # regexes; a command that starts with one runs without asking
output = ""                            # write the trajectory JSON here at each turn end; empty writes only the session journal
edit_tool = true                       # offer the edit tool beside bash
edit_tool_append_hint = false
tools.disabled = []                    # built in tools never offered, such as ["bash", "edit"]
compact_empty_result = true
text_tool_call_check = true
repeat_notice_after = 3                # 0 turns it off
batch_commands = false
output_spill = false
finish_check = false
requirement_check = "auto"             # auto, off, prompt, message or short
requirement_check_max_requests = 10
requirement_check_wording = "changed_only"
requirement_check_thinking = "first_off"
requirement_check_code_only = true

# ui: what the terminal shows
fullscreen = true
mouse = true
status_bar = true
banner = true
syntax_highlight = true
verbose = false

# models: named models, used with -m opus or model = "opus"
[models.opus]
provider = "anthropic"
model = "claude-opus-5-5"
label = "Opus 5.5"                     # optional, shown in the pickers

[models.qwen]
provider = "local"
model = "qwen"

# providers: one table for each provider; anthropic, openai, openrouter, local, ollama and replay exist already
[providers.anthropic]
auth = "auto"                          # auto, api_key or claude_code
effort = "medium"                      # sent as output_config.effort

[providers.local]
kind = "openai"
base_url = "http://localhost:8080/v1"
max_tokens = 8192
context_window = 65536                 # tokens; used instead of asking the server
stream = true

# compaction: ratios are shares of the model's context window
[compaction]
enabled = true
context_window = 0                     # tokens; 0 looks the window up, see compaction.md
trigger_ratio = 0.8
target_ratio = 0.6
# protect_recent_ratio = 0.2           # unset: 0.1 for Anthropic, 0.2 otherwise
protect_recent_max = 40000
min_reclaim_ratio = 0.1
min_reclaim_max = 20000
keep_recent_ratio = 0.1
# keep_first_ratio = 0.0               # unset: 0.28 for Anthropic, 0 otherwise
keep_first_max = 60000
mask_min_chars = 400
max_context_tokens = 0                 # 0 means no cap

[plan]                                 # only used when a plan is started with --plan, --plan-only or /plan
guard = "enforce"                      # enforce or prompt: refuse writes while planning, or only ask

# environment: where commands run
[environment]
kind = "local"                         # local or docker
cwd = ""                               # empty means the folder Umbra was started in
timeout = 120                          # seconds before a command is stopped
max_timeout = 600                      # the most seconds the model may ask for one command
persistent_shell = true
workspace_guard = "off"                # off, block or ask
allowed_paths = []
# output_limit_chars = 20000           # unset: 20000 for Anthropic, 10000 otherwise
shell = []                             # empty means bash, found automatically
show_cwd = true
change_summary = true
unseen_text_check = true
change_summary_skip_appends = true
command_file = true
output_code_page = false
image = ""                             # docker only
docker_executable = "docker"           # docker only
run_args = ["--rm"]                    # docker only
forward_env = []                       # docker only

[environment.env]                      # added to the variables Umbra sets by default
DEBIAN_FRONTEND = "noninteractive"

# memory: the few settings most people change; the memory section below lists the rest
[memory]
enabled = true
inject = "every_user_message"          # off, session_start or every_user_message
inject_budget_tokens = 800
extract = "on_close"                   # off or on_close
scope = "project_then_global"          # project, project_then_global or all

# hooks: see hooks.md for the events and the keys of a hook
[hooks]
enabled = true
max_stop_blocks = 3
output_limit_chars = 4000

[[hooks.pre_tool_use]]
name = "no push"
tool = "bash"
command = "git push"
run = "echo 'pushing is not allowed here' >&2; exit 2"

# mcp: which servers start
[mcp]
enabled = true
only = []                              # start only these servers; empty means all
disabled = ["ghidra"]
startup_timeout_seconds = 30
call_timeout_seconds = 120
defer_tools = "auto"                   # auto, always or never
defer_ratio = 0.1

[mcp_servers.docs]                     # the same shape as Claude Code's mcpServers entries
command = "npx"
args = ["-y", "@example/docs-mcp"]
env = { DOCS_TOKEN = "${DOCS_TOKEN}" }

[mcp_servers.remote]
type = "http"
url = "https://mcp.example.com/mcp"
headers = { Authorization = "Bearer ${REMOTE_TOKEN}" }

# skills, instructions, commands and sources: which files Umbra finds
[skills]
enabled = true
extra_paths = ["~/work/shared-skills"]
disabled = ["slack-emoji"]

[instructions]
enabled = true
max_bytes = 262144
extra_files = ["~/notes/house-rules.md"]

[commands]
enabled = true

[sources]                              # whose files to read; all on by default
claude = true
codex = true
gemini = true
opencode = true
cursor = true
copilot = true
windsurf = true
cline = true
agents = true
vscode = true
claude_desktop = true
umbra = true

[images]
max_long_edge = 1568                   # 0 never scales
max_bytes = 10485760
detect_paths = true
keep = "session"                       # or turn: never save an image

[templates]                            # empty means the built in template; see templates.md
system = ""
instance = ""
observation = ""
format_error = ""
action_regex = ""
compact_summary = ""
compact_resume = ""

[sessions]
auto_title = true
save = true

[usage]
enabled = true

[updates]
check = true
interval_hours = 24

[telemetry]
enabled = true
```

The `models` setting has two forms. The file above uses `[models.<name>]` tables. The older form is
a list of strings, and it cannot share a file with the tables:

```toml
models = ["local/qwen", "openrouter/anthropic/claude-sonnet-5-5"]
```

## Three ways to change a setting

| Way | Use it for |
|---|---|
| Edit the file | Any setting, including hooks and `mcp_servers`, which the other two ways do not write |
| `umbra config set <key> <value>` | One setting from a shell, or from a command the agent runs. `umbra config` also lists, reads and removes settings. It keeps the comments in the file. See [umbra config](command-line.md#umbra-config) |
| `/config` in the terminal view | A form with a section for each group of settings and a Test button for each provider. See [The terminal view](terminal.md) |

`umbra config set` and the `/config` modal use the same parser and the same file writer. Both write
`~/.umbra/config.toml`, or the project file when you ask for it, so a value means the same thing in
each of them. The modal sections are Models, Providers, Compaction, MCP, Behavior, Display,
Environment, Discovery, Images and Templates. The memory settings are in Behavior. The modal also
tags each field with the file its value comes from: `default`, `user file`, `project file` or
`changed` for an edit you have not saved.

### When a change takes effect

The `/config` modal applies a change at the time that fits the setting.

| Applies | Settings |
|---|---|
| At once, to the running session | `mode`, `step_limit`, `cost_limit`, `wall_time_limit_seconds`, `max_consecutive_format_errors`, `confirm_exit`, `keep_open`, `whitelist_actions`, `banner`, `status_bar`, `verbose`, `syntax_highlight`, `sessions.auto_title`, `usage.enabled`, and every `compaction.*` and `images.*` setting |
| From the next model call | `model`, `effort`, `models` and every `providers.*` setting |
| In the next session | Every other setting. After you save one of them the modal tags it `applies to the next session` |

`umbra config set` changes the file, so it applies to sessions that start afterward. `umbra session`
changes a session that is running. See [Command line](command-line.md#umbra-session).

## Settings

Each table lists a setting, its type and its default. A type that lists words, such as
`confirm, yolo, human, refuse`, accepts only those words. A setting that is a share of the context
window is a number from 0 to 1 in the file. `umbra config set` also accepts a percent such as `70`.
A default of `unset` means the file has no value, and the row says what Umbra uses instead.

Umbra can ask the model for actions in two ways. With `action_format = "tools"` the model makes
native tool calls. With `action_format = "text"` the model writes one fenced command in each reply.
[How it works](how-it-works.md) shows both.

### agent: model and effort

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `model` | text | empty | `provider/model`, or the name of a `[models.<name>]` table. A bare name that starts with `claude` means the `anthropic` provider. `-m` overrides it. See [Models and credentials](providers.md) |
| `effort` | `none, minimal, low, medium, high, xhigh, max, default` | empty | How much the model thinks. Empty or `default` sends nothing. Umbra sends the level in the field the model's maker reads. A level the model does not take becomes the highest level it takes below that level, or its lowest level above `none` when it takes none below. `--effort` and `/effort` override it. See [Thinking effort](effort.md) |

### agent: mode and limits

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `mode` | `confirm, yolo, human, refuse` | `confirm` | `confirm` asks before each command. `yolo` never asks. `human` lets you type the commands. `refuse` refuses every command without asking. See [Modes](modes.md) |
| `whitelist_actions` | list of regexes | empty | A command that starts with a match runs without asking in confirm mode. A regex that is not valid is skipped |
| `step_limit` | integer | 0 | Stop after this many model calls. 0 means no limit |
| `cost_limit` | number | 0 | Stop once the run has cost this many dollars. 0 means no limit. In a terminal Umbra asks for new limits when one is reached |
| `wall_time_limit_seconds` | integer | 0 | Stop after this many seconds. 0 means no limit |
| `max_consecutive_format_errors` | integer | 3 | End the run after this many replies in a row that Umbra cannot use |

### agent: how a turn ends and what the prompts do

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `finish` | `reply, submit` | `reply` | `reply`: a reply with no command ends the turn, and your next message continues the conversation. `submit`: every reply must run a command, and the run ends when a command prints `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT`. A mini-swe-agent YAML file sets `submit`. `--finish` sets it for one run |
| `confirm_exit` | boolean | true | When a turn ends in a terminal, wait for the next message instead of exiting. `--exit-immediately` sets it to false for one run |
| `keep_open` | boolean | false | An empty line at the task prompt or the follow up prompt asks again instead of ending the run. `--keep-open` sets it for one run. See [Command line](command-line.md#keep-open) |
| `action_format` | `tools, text` | `tools` | `tools` sends native tool calls. `text` asks for one fenced command in each reply. `--text` sets it for one run |
| `output` | text | empty | Write the trajectory JSON to this file at each turn end. Empty writes only the session journal. `-o` sets it for one run. See [Files Umbra keeps](files.md) |

### agent: tools and what the model reads back

[What a command result holds](#what-a-command-result-holds) shows the result that several of these
settings change.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `edit_tool` | boolean | true | In tool mode with a local environment, offer the `edit` tool beside `bash`. The `edit` tool replaces `old_text` with `new_text` in an existing file. Off, the model edits with `sed` or a heredoc |
| `edit_tool_append_hint` | boolean | false | The description of the `edit` tool also says to add lines at the end of a file with `bash` |
| `tools.disabled` | list | empty | Never offer these built in tools: `bash`, `edit`, `tool_search`, `recall`, `remember` or `task`. A call to one of them is refused, whatever the other settings say. Any other name is an error. Without `bash` the built in system prompt says that the session has no shell and does not list the skills, and `action_format` must be `tools` and `finish` must be `reply`. Without `tool_search` every MCP tool definition is sent. MCP servers are turned off with `mcp.disabled` |
| `compact_empty_result` | boolean | true | A command that returns 0 and prints nothing is sent back as one short line, `{"returncode": 0, "output": ""}` |
| `text_tool_call_check` | boolean | true | In tool mode, a reply that has no tool call but holds tool call markup as text, `<tool_call>` or `<function=`, is sent back to the model as a format error. Without it, such a reply ends the turn and nothing in it runs |
| `repeat_notice_after` | integer | 3 | After this many replies in a row in one turn that each run the same short command, once each run of digits is replaced, Umbra adds one line to the last result. The line says that independent commands can go in one reply. 0 turns it off |
| `batch_commands` | boolean | false | In tool mode, add a line to the system prompt that asks the model to send commands that do not depend on each other as several tool calls in one reply, and to send every edit and file write it already knows in one reply, followed by the command that checks them |
| `windows_temp_note` | boolean | false | On Windows, add a line to the system prompt: Windows programs do not see Git Bash's `/tmp`, so a script written there runs with its Windows path, for example `node "$(cygpath -w /tmp/x.mjs)"` |
| `scratch_folder` | boolean | false | Give each session a scratch folder beside its session file, named like the session file with `.scratch` in place of its extension, and add a line to the system prompt that asks the model to put helper scripts, backups and other files it makes for itself there, instead of in the project or in `/tmp`. The prompt names the folder with forward slashes, a form Git Bash and Windows programs both read. Umbra keeps the folder after the session ends. Only with a local environment |
| `test_failure_note` | boolean | false | Add a line to the system prompt that asks the model to read a test failure in one command, showing enough of the output, instead of running the tests again with another filter |
| `output_spill` | boolean | false | Save a command output over 10,000 characters whole to a file next to the trajectory, tell the model where the file is, and cut lines over 2,000 characters in what the model sees |

### agent: checks before the final reply

Two groups of settings ask the model to check its work before a turn ends. This section describes
them once, and the table that follows lists each setting.

`finish_check` and `requirement_check` act only when `finish` is `reply` and the environment is
local. The check is a message that Umbra sends in place of ending the turn. The message is sent
at most once in a turn, and only after the turn changed files.

- `finish_check = true` sends a message when the model replies right after changing files, with no
  command run since the last change. It asks the model to run the command that shows the change
  works. It has an effect when `requirement_check` is `off` or `prompt`.
- `requirement_check` asks the model to check each requirement of the request. Its values are in
  the table below. `auto` is `off` for the `anthropic` provider and `short` for every other
  provider, including a Claude model reached through an OpenAI compatible endpoint.
- Both settings find a change by comparing the files in the working folder before and after each
  command. They skip `.git`, `node_modules`, `target`, `__pycache__`, `.venv` and `.umbra`, and give
  up on a folder with more than 20,000 entries.

| `requirement_check` | What Umbra does |
|---|---|
| `auto` | `off` or `short`, as described above |
| `off` | Adds nothing |
| `prompt` | Adds one line to the system prompt: read the request again, run a command that checks each requirement it states, and never change a test's expected value to match the code |
| `message` | Sends one short message when the model ends a turn in which it changed files and the request holds a list of five or more numbered or bulleted items |
| `short` | Sends one short message when the model ends a turn that changed files within `requirement_check_max_requests` model calls. The message asks for inputs that the rules of the request decide and its examples do not show |

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `finish_check` | boolean | false | Described above |
| `requirement_check` | `auto, off, prompt, message, short` | `auto` | Described above |
| `requirement_check_max_requests` | integer | 10 | With `short`: the most model calls a turn may have used for the message to be sent |
| `requirement_check_wording` | see the list below | `changed_only` | With `short`: which message to send |
| `requirement_check_thinking` | `on, first_off, off` | `first_off` | With `short`: `first_off` sends the reply right after the message with thinking off, so the check costs no reasoning tokens. `off` sends every reply until the turn ends with thinking off. A server that ignores `enable_thinking` thinks as usual |
| `requirement_check_code_only` | boolean | true | With `short`: send the message only when the turn changed a source code file. The extensions are `js`, `mjs`, `cjs`, `ts`, `tsx`, `jsx`, `py`, `rb`, `go`, `rs`, `java`, `kt`, `c`, `h`, `cc`, `cpp`, `hpp`, `cs`, `php`, `swift`, `sh`, `ps1`, `lua` and `pl` |

#### The wordings of the short message

A turn "created a source file" when a command's result lists a file with one of the extensions
above as new (`A path`). The texts `nearest`, `changed_only`, `count` and the others are given in
the table.

| `requirement_check_wording` | Message sent |
|---|---|
| `probe` | "Before you finish, try inputs that the request's rules decide but its examples and tests do not show. Run them against your code and fix any result the rules do not allow." |
| `nearest` | "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." |
| `unrun` | The `nearest` text with "inputs its rules decide that you have not run yet" in place of "inputs its rules decide but its examples do not show" |
| `mirror` | "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and each invalid input it names repeated in every other part of the input. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." |
| `count` | "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and at least five invalid inputs the request does not name. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." |
| `count_new` | The `count` text when the turn created a source file, and the `nearest` text otherwise |
| `changed_only` | The `nearest` text when the turn created a source file. Otherwise: "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name. Fix a result the rules do not allow only in a file you already changed, and report any other." |
| `changed_names` | The `nearest` text when the turn created a source file. Otherwise the `changed_only` text followed by "Then compare every name the request spells out with the name you wrote." |
| `changed_listed` | The `nearest` text when the turn created a source file. Otherwise the `changed_only` text. When the turn added lines that define a test, it also adds "You added these test names in this turn: " with up to 20 of the names, then "Compare each one with the name the request spells out for it." A test is a `def`, `function`, `fn`, `func` or `class` whose name starts with `test`, or any definition in a test file such as `test_x.py`, `x.test.js` or a file in a `tests` folder |

### What a command result holds

The model receives the result of each command as a JSON object. This is a real result from a
command that created a folder and a file in it and then stayed in that folder:

```json
{
  "returncode": 0,
  "output": "done\n",
  "cwd": "notes",
  "changed": ["A notes/a.txt"]
}
```

`returncode` and `output` are always present. The `environment` settings below add the other
fields:

- `cwd` is added by `environment.show_cwd` when the shell ends in a folder below the working folder.
- `changed` is added by `environment.change_summary`. Each entry starts with `A` for a new file, `D`
  for a deleted file or `M` for a changed file. An `M` entry also says how many lines changed and at
  which line numbers, and whether the line endings, the byte order mark or the final newline
  changed, for example `M Makefile: 1 line added at line 1744; line endings LF -> CRLF on 1743
  lines`.
- `full_output_file` is added by `output_spill` when a command printed more than 10,000 characters.
- An output longer than `environment.output_limit_chars` is replaced by `output_head`,
  `output_tail` and `elided_chars`. The head and the tail each hold half of the limit.

### ui

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `fullscreen` | boolean | true | Open the terminal's alternate screen with a scrollable transcript. Only when stdin and stdout are terminals and the run is not `--quiet`. `--no-fullscreen` or `UMBRA_FULLSCREEN=0` prints inline instead. See [The terminal view](terminal.md) |
| `mouse` | boolean | true | Turn on mouse reporting in the fullscreen view, so clicks work and a drag selects text and copies it. `--no-mouse` or `UMBRA_MOUSE=0` turns it off. In a classic Windows console window the mouse is off unless `UMBRA_MOUSE=1` |
| `status_bar` | boolean | true | Draw the status bar under the output in a terminal. `--no-status-bar` or `UMBRA_STATUS_BAR=0` turns it off for one run |
| `banner` | boolean | true | Draw the header with the logo, version, model and folder when a run starts in a terminal. Never drawn into a pipe or with `--quiet`. `UMBRA_BANNER=0` turns it off and `UMBRA_BANNER=1` draws it into a pipe |
| `syntax_highlight` | boolean | true | Color the code in fenced code blocks of replies by the language of the fence. See [How replies are drawn](rendering.md) |
| `verbose` | boolean | false | Print every detail of a run: the step cost before each reply, whole command outputs, whole format errors, and every compaction attempt. `--verbose` sets it for one run |

### environment

These settings say where and how commands run. [Where commands run](environment.md) explains the
local shell, Docker and the workspace guard.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `environment.kind` | `local, docker` | `local` | Run commands in a local shell, or in a Docker container. `--docker <image>` sets it to `docker` for one run |
| `environment.cwd` | text | empty | The working folder. Empty means the folder Umbra started in, or `/` in a container |
| `environment.timeout` | integer | 120 | Seconds before a command and everything it started is stopped. The model can ask for another timeout with the `timeout` argument of `bash` |
| `environment.max_timeout` | integer | 600 | The most seconds the model may ask for with the `timeout` argument |
| `environment.shell` | list | empty | The program and flags that run a command text, such as `["zsh", "-c"]`. Empty means bash, found automatically. On Windows without Git Bash, Umbra uses `cmd /C` |
| `environment.env` | table | six variables | Environment variables added to every command. The defaults are `PAGER=cat`, `MANPAGER=cat`, `LESS=-R`, `PIP_PROGRESS_BAR=off`, `TQDM_DISABLE=1` and `GIT_PAGER=cat`. A table in your file adds to them |
| `environment.persistent_shell` | boolean | true | Local bash only: each command starts in the folder and with the exported variables the previous command ended with. `false` starts every command fresh |
| `environment.workspace_guard` | `block, ask, off` | `off` | Local only. A command whose text names a path outside the working folder is run with `off`, refused with `block`, and asked about in confirm mode with `ask`. The default was `block` until task-3432. It keeps the model from searching your disk and is not a sandbox |
| `environment.allowed_paths` | list | empty | More folders the workspace guard allows, such as `["~/shared/data"]` |
| `environment.output_limit_chars` | integer | unset | The most characters of one command's output the model sees, half from each end. Unset means 20,000 for the `anthropic` provider and 10,000 for every other provider. At 20000 or more the system prompt asks the model to read a file whole with `cat` when it is under about one line for every 40 characters of the limit, rounded down to a hundred lines (500 lines at 20000, 1000 at 40000), and a longer one in parts of a few hundred lines |
| `environment.show_cwd` | boolean | true | Local only. Add the `cwd` field to a result when the shell is below the working folder. With a Claude model the output also ends with a sentence that gives the full path of the folder |
| `environment.change_summary` | boolean | true | Local only. Add the `changed` field to a result. At most 8 files are listed, then `and N more`. A file over 256 KB, or a binary file, is listed with no counts. A working folder with more than 5,000 files turns the list off for the session |
| `environment.unseen_text_check` | boolean | true | Local only, with `environment.change_summary`. When a command adds a run of non ASCII characters to a file, and the run is in no earlier message, file or output, the entry for that file names the characters and their code points. A miscopied character in text the model typed can then be checked against the request |
| `environment.change_summary_skip_appends` | boolean | true | Local only, with `environment.change_summary`. A command that only adds whole lines at the end of a file with `>>` does not list that file, such as `echo step 20 >> log.txt`. An entry that names new non ASCII text is always kept |
| `environment.command_file` | boolean | true | Local bash and similar shells. Umbra writes each command to a script file in the temp folder and runs the file. With `false`, the command text goes after `-c`, and Git Bash on Windows cuts that argument at about 8,170 characters and turns two backslashes in a row into one |
| `environment.output_code_page` | boolean | false | Local only, on Windows. A line of output that is not valid UTF-8 is decoded with the system's ANSI code page, so a letter such as `é` that Python wrote in that code page reaches the model. Other systems always decode output as UTF-8 |
| `environment.image` | text | empty | Docker only. The image to start. It must be set when `environment.kind` is `docker` |
| `environment.docker_executable` | text | `docker` | Docker only. The command that runs Docker |
| `environment.run_args` | list | `["--rm"]` | Docker only. Arguments for `docker run` |
| `environment.forward_env` | list | empty | Docker only. Host environment variables copied into the container when they are set |

### compaction

Compaction keeps a long session inside the model's context window. It has two steps. First Umbra
replaces the output of old commands with a short note. If the request is still larger than
`compaction.target_ratio` of the window after that, Umbra asks the model to summarize the middle of
the history. [Long sessions and compaction](compaction.md) explains both steps. A ratio is a share
of the model's context window.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `compaction.enabled` | boolean | true | Compact the history when it nears the window. `--no-compact` turns it off for one run |
| `compaction.context_window` | integer | 0 | The window in tokens. 0 uses the provider's own `context_window`, then a table of known models, then the server's answer, then 128,000. `--context-window <tokens>` sets it for one run. See [Long sessions and compaction](compaction.md#the-context-window-umbra-uses) |
| `compaction.max_context_tokens` | integer | 0 | Compact as if the window were at most this many tokens, so a long session stays fast. 0 means no cap |
| `compaction.trigger_ratio` | share | 0.8 | Compact when the estimated request passes this share of the window |
| `compaction.target_ratio` | share | 0.6 | A first step that leaves the request above this share is followed by a summary |
| `compaction.protect_recent_ratio` | share | unset | The newest outputs worth this share of the window are never replaced. Unset means 0.1 for the `anthropic` provider and 0.2 for every other provider |
| `compaction.protect_recent_max` | integer | 40000 | The protected outputs are never more than this many tokens |
| `compaction.min_reclaim_ratio` | share | 0.1 | The first step must free this share of the window, or it replaces nothing |
| `compaction.min_reclaim_max` | integer | 20000 | The amount the first step must free is never more than this many tokens |
| `compaction.keep_recent_ratio` | share | 0.1 | The newest turns worth this share of the window are kept word for word after a summary |
| `compaction.keep_first_ratio` | share | unset | Neither step changes the first part of the history worth this share of the window, so the next request reads that part from the prompt cache. 0 is off. Unset means 0.28 for the `anthropic` provider and 0 for every other provider |
| `compaction.keep_first_max` | integer | 60000 | The kept first part is never more than this many tokens |
| `compaction.mask_min_chars` | integer | 400 | An output shorter than this many characters is never replaced |

### plan

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `plan.guard` | `enforce, prompt` | `enforce` | What Umbra does while a session is planning. `enforce` refuses the `edit` tool and every command that writes files, with a result that starts with `Refused while planning.` `prompt` only asks the model in its message not to change files. See [Plan mode](plan-mode.md) |

### agents

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `agents.enabled` | true or false | `false` | Offer the `task` tool, which runs a sub task in a separate conversation and returns only its report. `--agents` and `--no-agents` set it for one run. See [Sub agents](sub-agents.md) |
| `agents.context` | `auto, inherit, fresh` | `auto` | What a sub agent starts with. `auto` gives `general` a fresh start on the `anthropic` kind and a copy of the conversation elsewhere, and gives `explore` a fresh start when the provider keeps several conversations cached |
| `agents.report_chars` | integer | `2400` | Characters of a sub agent's report kept in its result |
| `agents.excerpt_chars` | integer | `6000` | Characters of the file lines Umbra copies for the places a report cites. `0` copies none |
| `agents.brief_request` | true or false | `true` | A sub agent with a fresh start gets the person's messages of the turn as background |
| `agents.brief_read_less` | true or false | `false` | A sub agent with a fresh start is told to read only what the task needs and to pull out the lines that matter with shell commands before it reads a whole file. See [Sub agents](sub-agents.md) |
| `agents.directive_place` | `result, message` | `result` | Where a sub agent that inherits the conversation reads its task. `result` puts it in the result of its own `task` call, and `message` puts it in a user message after a short result. See [Sub agents](sub-agents.md) |
| `agents.tool_wording` | `default, use_list, self_list, short` | `default` | The description of the `task` tool. `use_list` adds a list of when to use it, `self_list` a list of when to do the work yourself, and `short` is only the sentence that says what the tool does. See [Sub agents](sub-agents.md) |
| `agents.explore.steps` | integer | `20` | The most requests of a read only sub agent |
| `agents.general.steps` | integer | `40` | The most requests of a sub agent that may change files |

### providers

A provider is a model server. Umbra has six without any configuration: `anthropic`, `openai`,
`openrouter`, `local` (llama.cpp on port 8080), `ollama` and `replay`. A `[providers.<name>]`
table adds a provider or changes one. A provider that has the name of a built in one keeps its own
values and gains the missing `kind`, `base_url` and `api_key_env`. [Models and credentials](providers.md)
describes each provider. [Local models](local-models.md) covers a model on your machine.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `providers.<name>.kind` | `anthropic, openai, replay` | the built in value | The wire format. `openai` is any OpenAI compatible server |
| `providers.<name>.base_url` | text | the built in value | The server address, such as `http://localhost:8080/v1` |
| `providers.<name>.api_key_env` | text | the built in value | The environment variable that holds the key. Preferred over `api_key` |
| `providers.<name>.api_key` | text | empty | The key itself, saved as plain text in the config file. `umbra config` prints it as `(set)` |
| `providers.<name>.auth` | `auto, api_key, claude_code` | `auto` | Anthropic only: use the API key, or the Claude Code login |
| `providers.<name>.headers` | table | empty | Extra request headers |
| `providers.<name>.max_tokens` | integer | unset | The most tokens one reply may have. See [Models and credentials](providers.md) for what Umbra sends when it is unset |
| `providers.<name>.temperature` | number | unset | Sent only when set. Current Claude models reject any value but the default |
| `providers.<name>.cache_keeps` | `one, many` | unset | Whether the server keeps a conversation's prompt cache while another conversation runs. Unset means `many` for the `anthropic` kind and for an `openai` kind server on another machine, and `one` otherwise. It decides what a read only sub agent starts with. See [Sub agents](sub-agents.md) |
| `providers.<name>.effort` | `low, medium, high, xhigh, max` | unset | Anthropic only: sent as `output_config.effort`. The top level `effort` overrides it |
| `providers.<name>.input_cost_per_mtok` | number | unset | Dollars per million input tokens, for a model that is not in the price table. See [Cost and usage](cost.md) |
| `providers.<name>.output_cost_per_mtok` | number | unset | Dollars per million output tokens, for a model that is not in the price table |
| `providers.<name>.extra_body` | table | empty | Extra JSON fields merged into every request |
| `providers.<name>.replay_file` | text | empty | Replay only: a JSON file of scripted replies |
| `providers.<name>.max_retries` | integer | 9 | How many times a failed call is tried again |
| `providers.<name>.context_window` | integer | unset | The model's window in tokens, used instead of asking the server. `compaction.context_window` wins when it is above 0. `openai` kind only |
| `providers.<name>.stream` | boolean | true | Stream the reply, so Ctrl+C stops the server generating. For Anthropic it also lets `max_tokens` be the model's largest output |
| `providers.<name>.send_reasoning` | boolean | true | OpenAI compatible servers: send each reply's reasoning text back, so the server's prompt cache covers the whole history |
| `providers.<name>.reasoning_history` | integer | unset | OpenAI compatible servers: send reasoning text back with only the last N replies. Unset sends it with every reply |
| `providers.<name>.reasoning_floor_tokens` | integer | unset | OpenAI compatible servers: older replies lose their reasoning text in batches, once this many tokens of it can go. Unset means 2,000 unless `reasoning_history` is set. 0 sends every reply's reasoning |
| `providers.<name>.reasoning_floor_share` | number | 0.15 | With `reasoning_floor_tokens`: the share of the last prompt the reasoning must reach before the floor moves |
| `providers.<name>.reasoning_floor_keep` | integer | 2 | With `reasoning_floor_tokens`: the last replies that always keep their reasoning |
| `providers.<name>.reasoning_floor_elide_chars` | integer | unset | With `reasoning_floor_tokens`: in replies before the floor, a tool call argument longer than this keeps only its first line. Unset sends it whole |
| `providers.<name>.preserve_thinking` | boolean | true on this machine | OpenAI compatible servers: ask the chat template to keep the reasoning of earlier turns. On for a server on this machine, off for any other |
| `providers.<name>.thinking` | `on, off, first` | unset | Servers with a Qwen style chat template: `first` thinks only on the first request of a turn. Unset leaves it to the server |
| `providers.<name>.reply_limit` | integer | unset | OpenAI compatible servers: `max_tokens` for an ordinary reply. A reply cut at it is asked again once with the normal limit. Unset or 0 means no reply limit |
| `providers.<name>.reply_limit_resend` | `thinking_off, thinking_on` | `thinking_off` | How the request after a cut reply is asked for |
| `providers.<name>.reasoning_budget` | integer | unset | OpenAI compatible servers: the most reasoning tokens one reply may spend. Must be below `max_tokens`. Unset or 0 sends nothing |
| `providers.<name>.reasoning_budget_after_change` | integer | unset | The reasoning budget once the current turn has changed a file. Unset or 0 keeps `reasoning_budget` |
| `providers.<name>.reasoning_budget_field` | text | `thinking_budget` | The request field that carries the reasoning budget: `thinking_budget` (NInfer) or `thinking_token_budget` (vLLM) |

### models

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `models` | list or tables | empty | Models that the `/model` picker and an editor's model picker offer after `model`. Either a list of `provider/model` strings or `[models.<name>]` tables. A name from a table works with `-m`, `UMBRA_MODEL` and `model` |
| `models.<name>.provider` | text | none | The provider this name uses: a name under `[providers]`, such as `anthropic` or `local`. `umbra config set` refuses a name that no config file defines |
| `models.<name>.model` | text | none | The model id sent to the provider |
| `models.<name>.label` | text | empty | The name shown in the pickers |

A table entry can also be one `provider/model` string, such as `opus = "anthropic/claude-opus-5-5"`.
See [Editors and ACP](acp.md) for the model picker of an editor.

### memory

Memory keeps earlier sessions in a searchable store and adds what matches each message to it.
[Memory](memory.md) explains how it works. `--no-memory` and `UMBRA_MEMORY=0` turn it off for one
run.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `memory.enabled` | boolean | true | Turn memory on |
| `memory.store` | text | empty | The store file. Empty means `~/.umbra/memory/memory.rdb` |
| `memory.inject` | `off, session_start, every_user_message` | `every_user_message` | When Umbra adds a memory block to a message |
| `memory.inject_budget_tokens` | integer | 800 | The most tokens one block holds |
| `memory.min_confidence` | number | 0 | A search result scored under this is left out, so a search with no good answer adds nothing |
| `memory.pinned_chars` | integer | 1200 | Characters of preference and convention notes shown at the start of a session |
| `memory.vectors` | `auto, off` | `off` | `auto` also searches by meaning when the embedding model is installed |
| `memory.rerank` | `auto, off` | `off` | `auto` reranks results with the cross encoder when it is installed |
| `memory.extract` | `off, on_close` | `on_close` | `on_close` makes one model call when a session ends, to write candidate notes |
| `memory.rule_check` | boolean | true | One short model call for each new preference or convention note keeps it pinned only when it is a standing rule |
| `memory.scope` | `project_then_global, project, all` | `project_then_global` | Which projects a search reads |
| `memory.index_tool_results` | `none, head_tail_600, whole` | `head_tail_600` | How much of a command's output is stored |
| `memory.recall_tool` | boolean | false | Offer the `recall` tool, which searches earlier sessions |
| `memory.remember_tool` | boolean | false | Offer the `remember` tool, which saves a note |
| `memory.key_env` | text | `UMBRA_MEMORY_KEY` | The environment variable that holds the store's encryption key. Read once when Umbra starts. A project's config cannot change it |
| `memory.require_key` | boolean | false | Refuse to open or create a store without a key. A project's config can turn it on and cannot turn it off |
| `memory.embedding_dir` | text | empty | The folder that `inillucent setup-embeddings` installed into. Empty means the folder Inillucent uses for your account. A project's config cannot change it |

The `/config` modal leaves out the last three settings above, which are read when Umbra starts or
protect the store. It also leaves out the settings below, which the memory evaluation chose between.
Edit them in the file only when you work on memory itself.

| Setting | Default | Meaning |
|---|---|---|
| `memory.threshold_on` | `confidence` | Which score `memory.min_confidence` is compared with: `confidence` or `rerank` |
| `memory.rerank_depth` | 60 | How many rows the reranker scores. Fixed when the store is created |
| `memory.fusion` | `adaptive` | How the keyword and vector lists combine: `adaptive`, `rrf` or `weighted`. Fixed when the store is created |
| `memory.vector_weight` | 0.5 | The vector weight when `memory.fusion` is `weighted` |
| `memory.k` | 60 | How many hits a search collects before the threshold and the budget |
| `memory.max_items` | 8 | The most items one block shows |
| `memory.unit` | `exchange` | What one stored window is: `exchange`, `message` or `tokens` |
| `memory.window_tokens` | 400 | The most tokens in one stored window |
| `memory.index_summaries` | false | Store compaction summaries as windows too |
| `memory.hint` | false | Add a one line note about the `recall` tool to the first message when the block is empty |
| `memory.dates` | true | Show each item's date and age |
| `memory.stale_warning` | true | Say in the block that records may be out of date |
| `memory.order` | `oldest_first` | The order of the items: `oldest_first` or `best_first` |
| `memory.placement` | `in_message` | Where the block goes: `in_message` or `separate_message` |
| `memory.recency_half_life_days` | 30 | Days after which an item's score is halved. 0 turns the recency term off |
| `memory.query` | `message` | The search words: `message` or `message_and_project` |
| `memory.index_on_start` | true | Index sessions that closed without being indexed when a session starts |
| `memory.recall_timeout_ms` | 500 | A search that takes longer than this many milliseconds is counted as slow in `umbra memory stats`. The block is still added |
| `memory.block_note` | empty | The wording of the first line of the block. Empty uses the wording of `memory.block_style` |
| `memory.block_style` | `data_only` | `data_only` or `by_role`: whether every record is data, or the person's stated rules are followed |
| `memory.tool_weight` | 1.0 | A command output window's score is multiplied by this. 1 leaves it alone |
| `memory.dedupe` | true | Keep only the best of hits whose text is the same |
| `memory.injection_filter` | true | Leave out assistant and tool windows that try to steer a later session |
| `memory.pin_candidates` | true | Pin the candidate notes from the notes pass as well as the active notes |
| `memory.note_slots` | 3 | Places at the top of the block kept for the best notes. 0 keeps none |
| `memory.budget_covers_pinned` | true | Count the pinned notes against `memory.inject_budget_tokens` |
| `memory.pinned_order` | `tiers` | `newest` or `tiers`: how pinned notes are ordered |
| `memory.global_pin_chars` | 600 | Characters of global candidate notes pinned with `memory.pinned_order` set to `tiers` |
| `memory.note_slot_tokens` | 200 | The most tokens the note places use. 0 means no limit |
| `memory.search_min_tokens` | 450 | The fewest tokens the search gets when `memory.budget_covers_pinned` is on |
| `memory.note_slot_boost` | false | Move a note up the note places when its source session has one of the top 10 raw hits |
| `memory.note_query_stopwords` | false | Drop the common request words from the notes search |
| `memory.pinned_rank` | `local` | `search` or `local`: how candidates are ranked with `memory.pinned_order` set to `tiers` |
| `memory.pinned_keywords` | true | With `memory.pinned_rank` set to `local`, rank by the search keywords of a note as well as its text |
| `memory.pinned_ties` | `newest` | The order of candidates the ranking cannot tell apart: `newest` or `oldest` |
| `memory.pinned_min_terms` | 1 | With `memory.pinned_rank` set to `local`, the fewest message words a candidate must hold to rank ahead of the others |
| `memory.pinned_terms_clean` | false | With `memory.pinned_rank` set to `local`, leave common English words out and count a plural as its singular |
| `memory.pinned_session_words` | true | With `memory.pinned_rank` set to `local`, rank by the title of the source session as well |
| `memory.pinned_precedence` | true | Say on the pinned line that a message asking for something a pinned rule forbids wins |
| `memory.records` | `raw_and_notes` | Which records a search reads: `raw_and_notes`, `raw_only` or `notes_only` |
| `memory.index_before_compaction` | true | Index the whole session again before a summary, so text the summary removes stays searchable |
| `memory.inject_roles` | `all` | Which windows a search reads: `all`, `no_tool` or `user` |
| `memory.max_per_session` | 0 | The most items one session may add to a block. 0 is no limit |
| `memory.query_stopwords` | false | Leave words every coding request uses out of the search |
| `memory.global_hints` | true | Store a second copy, with global scope, of a message that states a rule for every project |

### hooks

A hook is a command Umbra runs at a fixed point of a session. [Hooks](hooks.md) explains the events,
the keys of a hook and what a hook receives and answers.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `hooks.enabled` | boolean | true | Run the hooks in the config files. `--no-hooks` turns every hook off for one run |
| `hooks.max_stop_blocks` | integer | 3 | How many times in a row `stop` hooks may keep one turn open |
| `hooks.output_limit_chars` | integer | 4000 | The most characters of hook text one tool call or event adds to what the model reads |
| `hooks.<event>` | list of tables | none | One `[[hooks.<event>]]` table for each hook. The events are `session_start`, `user_prompt_submit`, `pre_tool_use`, `post_tool_use`, `pre_compact`, `post_compact`, `stop`, `notification` and `session_end` |

### mcp

MCP servers give the model more tools. [MCP](mcp.md) explains the files Umbra searches for servers
and the `/mcp` panel.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `mcp.enabled` | boolean | true | Start MCP servers. `--no-mcp` turns it off for one run |
| `mcp.only` | list | empty | Start only these servers. Empty means every server found. `--mcp a,b` sets it for one run |
| `mcp.disabled` | list | empty | Never start these servers |
| `mcp.startup_timeout_seconds` | integer | 30 | Seconds to wait for a server to start |
| `mcp.call_timeout_seconds` | integer | 120 | Seconds to wait for a tool call |
| `mcp.defer_tools` | `auto, always, never` | `auto` | Send MCP tools by name only, with a `tool_search` tool that loads their definitions. `auto` does it when the definitions would take more than `mcp.defer_ratio` of the window. Loaded tools are sent with every later request and loaded again on `--resume` |
| `mcp.defer_ratio` | share | 0.1 | The share of the context window the tool definitions may take before `auto` defers them |
| `mcp_servers.<name>` | table | none | A server defined in the config, in the same shape as Claude Code's `mcpServers` entries |

The `/mcp` panel with "all sessions" selected, the checkboxes in the MCP section of `/config`, and
`umbra mcp enable <name>` and `umbra mcp disable <name>` change `mcp.only` and `mcp.disabled` for
you. `umbra config set mcp_servers.<name>` is not available for a server definition. Edit the file.

### skills

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `skills.enabled` | boolean | true | Load skills. `--no-skills` turns it off for one run |
| `skills.extra_paths` | list | empty | More folders that hold skill folders |
| `skills.disabled` | list | empty | Skill names to leave out |

[Skills](skills.md) explains what a skill is and where Umbra looks for one.

### instructions

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `instructions.enabled` | boolean | true | Read `CLAUDE.md`, `AGENTS.md` and the other instruction files. `--no-instructions` turns it off for one run |
| `instructions.max_bytes` | integer | 262144 | Stop adding instruction files after this many bytes |
| `instructions.extra_files` | list | empty | More files to always include |

### commands

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `commands.enabled` | boolean | true | Load your own slash commands, such as the files in `.claude/commands`. See [Slash commands](slash-commands.md) |

### sources

Each `sources.<name>` setting turns on the files of one other tool. All are `true` by default.
`--no-source <name>` turns one off for one run. [Where files are found](discovery.md) lists what each
source supplies.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `sources.claude`, `sources.codex`, `sources.gemini`, `sources.opencode`, `sources.cursor`, `sources.copilot`, `sources.windsurf`, `sources.cline`, `sources.agents`, `sources.vscode`, `sources.claude_desktop`, `sources.umbra` | boolean | true | Read that tool's files |

### images

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `images.max_long_edge` | integer | 1568 | An image whose long edge is bigger is scaled down to this many pixels. 0 never scales |
| `images.max_bytes` | integer | 10485760 | An image whose base64 text is bigger is refused. 0 turns the check off |
| `images.detect_paths` | boolean | true | Attach image files whose paths are typed in a task, a follow up task or a comment |
| `images.keep` | string | `session` | `session` keeps an image in the history and in the saved session. `turn` never saves it, and removes it from the history when its turn ends |

[Images](images.md) explains how an image reaches the model.

### templates

Each setting holds the text of a prompt template. Empty means the built in template. See
[Prompt templates](templates.md) for each template and its variables.

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `templates.system` | text | empty | The system prompt |
| `templates.instance` | text | empty | The first message of a task |
| `templates.observation` | text | empty | The result of a command |
| `templates.format_error` | text | empty | The message sent when a reply cannot be used |
| `templates.action_regex` | text | empty | Text mode only: the regex that finds the command in a reply. It needs one capture group |
| `templates.compact_summary` | text | empty | The request for a summary when the history is compacted |
| `templates.compact_resume` | text | empty | The message that carries the summary into the shortened history |

### sessions

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `sessions.auto_title` | boolean | true | After the first turn in a terminal, send one small request to the session's model for a title of at most 6 words and a one sentence summary. Both are saved in the session list. Until then the title is the first line of the first prompt. `false` turns the request off. See [Sessions](sessions.md) |
| `sessions.save` | boolean | true | Write each session to disk, so it can be listed and resumed. `false` keeps the conversation in memory only: no journal, no index entry, and no [memory](memory.md) of the session. With `memory.enabled = true` in a config file, memory keeps [notes only](memory.md#notes-without-saved-sessions). `output` and `-o` still write the trajectory file they name |

### usage

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `usage.enabled` | boolean | true | Show the weekly usage bar in the status bar when the provider uses a Claude login. `false` turns the polling and the bar off. See [Cost and usage](cost.md) |

### updates

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `updates.check` | boolean | true | Look for a newer release when an interactive session starts in the fullscreen view. `UMBRA_UPDATE_CHECK=0` turns it off for one run |
| `updates.interval_hours` | integer | 24 | Hours between two checks |

[Updates](command-line.md#updates) describes the prompt, the install and `umbra update`.

### telemetry

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `telemetry.enabled` | boolean | true | Send anonymous usage statistics: which commands and tools are used, and how often they fail. Never a prompt, code, a path or a file name. `UMBRA_TELEMETRY=off` turns it off for one run. See [Usage statistics and privacy](privacy.md) |

## Settings for a local model

These five settings are off by default. Together they are the configuration measured on a local
Qwen 27B model against pi 1.3.0. This is the configuration from the run's own settings file:

```toml
environment.output_limit_chars = 40000
test_failure_note = true
scratch_folder = true
memory.extract = "off"
batch_commands = true
```

| Measurement | Defaults | These settings | pi 1.3.0 |
|---|---|---|---|
| 24 planning tasks, 10 reps: tasks passed | 65.0% | 72.9% | 68.3% |
| 24 planning tasks: model requests per passed task | 49.7 | 35.8 | 29.8 |
| 61 task suite, 3 reps: tasks passed | 89.1% | 94.0% | 80.3% |
| 61 task suite: model requests per passed task | 26.3 | 21.4 | 33 |

On the planning tasks, the gains are on tasks that add a feature to a goal (+21.7 points) and tasks
that split a large file into modules (+20.0 points). Tasks whose request can be read two ways pass
less often: 75.0% against 81.7% with the defaults, because the model acts on one reading more often.
`memory.extract = "off"` saves the requests that write notes at the end of each session, which a
single session never reads back. Leave memory on when later sessions should recall earlier ones.
With memory left on and the other four settings, the planning tasks passed 68.8% and needed 40.8
model requests per passed task, against 68.3% and 29.8 for pi 1.3.0.
