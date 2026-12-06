# Configuration

Umbra works with no config file. When you want to change something, the settings are read from
these places, and each one overrides the one before it, setting by setting:

```mermaid
flowchart LR
    A[Built in defaults] --> B[~/.umbra/config.toml] --> C[project/.umbra/config.toml] --> D[each -c file, in order] --> E[command line options]
```

`umbra config` prints the result. A `-c` file can also be a mini-swe-agent YAML config; its
`agent`, `model` and `environment` sections are mapped onto the settings below, so its prompts and
limits work unchanged.

## A complete example

```toml
# ~/.umbra/config.toml

model = "anthropic/claude-haiku-5-5"   # provider/model, or a name from [models.<name>]
models = ["local/qwen"]                # more models the pickers offer; or write [models.<name>] tables, shown below
mode = "confirm"                       # confirm, yolo or human
action_format = "tools"                # tools or text
finish = "reply"                       # reply (a reply with no command ends the turn) or submit
step_limit = 0                         # model calls; 0 means no limit
cost_limit = 0                         # dollars; 0 means no limit
wall_time_limit_seconds = 0
max_consecutive_format_errors = 3
confirm_exit = true                    # ask for a follow up task when the agent finishes
status_bar = true                      # context bar, agent time, cost, model and weekly usage under the output
banner = true                          # umbra banner with the logo, version, model and folder at start
fullscreen = true                      # open on the alternate screen with a scrollable transcript
mouse = true                           # mouse reporting in the fullscreen view: clicks, and a drag selects and copies
syntax_highlight = true                # color the code in fenced code blocks of replies
verbose = false                        # every detail: step costs, whole outputs, full errors
whitelist_actions = ["ls", "cat ", "git (status|diff|log)"]   # run without asking
output = ""                            # write the trajectory JSON here at each turn end; empty writes only the session journal

[environment]
kind = "local"                         # local or docker
cwd = ""                               # empty means the folder Umbra was started in
timeout = 120                          # seconds before a command is killed, unless the model asks for another timeout
max_timeout = 600                      # the most seconds the model may ask for one command
persistent_shell = true                # each command starts in the folder and with the variables the last one ended with
workspace_guard = "block"              # block, ask or off: a command that names a path outside the working directory
allowed_paths = []                     # more folders the workspace guard allows
output_limit_chars = 10000             # the most characters of a command's output the model sees, half from each end; unset: 20000 for Anthropic, 10000 otherwise
shell = []                             # empty means bash, found automatically
image = ""                             # docker only
run_args = ["--rm"]                    # docker only
forward_env = []                       # docker only: host variables copied into the container

[environment.env]
PAGER = "cat"
MANPAGER = "cat"
GIT_PAGER = "cat"

[models.opus]                          # a named model; use it with -m opus or model = "opus"
provider = "anthropic"
model = "claude-opus-5-5"
label = "Opus 5.5"                     # optional, shown in the pickers

[sessions]
auto_title = true                      # one small request after the first turn for a session title and summary

[usage]
enabled = true                         # the weekly usage bar, for a Claude login

[providers.local]
kind = "openai"
base_url = "http://localhost:8080/v1"
max_tokens = 8192

[providers.anthropic]
effort = "medium"                      # sent as output_config.effort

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

[instructions]
enabled = true
max_bytes = 262144
extra_files = ["~/notes/house-rules.md"]

[skills]
enabled = true
extra_paths = ["~/work/shared-skills"]
disabled = ["slack-emoji"]

[commands]
enabled = true

[mcp]
enabled = true
only = []                              # start only these servers; empty means all
disabled = ["ghidra"]
startup_timeout_seconds = 30
call_timeout_seconds = 120
defer_tools = "auto"                   # auto, always or never: send MCP tools by name behind tool_search
defer_ratio = 0.1                      # auto defers past this share of the context window

[mcp_servers.docs]                     # same shape as Claude Code's mcpServers entries
command = "npx"
args = ["-y", "@example/docs-mcp"]
env = { DOCS_TOKEN = "${DOCS_TOKEN}" }

[mcp_servers.remote]
type = "http"
url = "https://mcp.example.com/mcp"
headers = { Authorization = "Bearer ${REMOTE_TOKEN}" }

[templates]                            # empty means the built in template
system = ""
instance = ""
observation = ""
format_error = ""
action_regex = ""                      # text mode; one capture group for the command
compact_summary = ""                   # the request for a summary when the history is compacted
compact_resume = ""                    # the message that carries the summary

[compaction]                           # ratios are shares of the model's context window
enabled = true                         # --no-compact turns it off for one run
context_window = 0                     # tokens; 0 asks the server, then a table, then 128000
trigger_ratio = 0.8                    # compact when the request estimate passes this
target_ratio = 0.6                     # a mask pass that leaves more than this is followed by a summary
protect_recent_ratio = 0.2             # the newest seen outputs worth this are never masked; unset: 0.1 for Anthropic, 0.2 otherwise
protect_recent_max = 40000             # ...and never more than this many tokens
min_reclaim_ratio = 0.1                # a mask pass must free at least this
min_reclaim_max = 20000                # ...capped at this many tokens
keep_recent_ratio = 0.1                # the newest turns kept word for word after a summary
keep_first_ratio = 0.0                 # the first part worth this is never masked or summarized; unset: 0.28 for Anthropic, 0 otherwise
keep_first_max = 60000                 # ...and the kept first part is never more than this many tokens
mask_min_chars = 400                   # shorter outputs are never masked

[plan]                                 # only used when a plan is started with --plan, --plan-only or /plan
guard = "enforce"                      # enforce or prompt: refuse writes while planning, or only ask
tracking = "off"                       # off or checklist: send the plan again while working
remind_every = 8                       # model requests between two reminders of the plan

[images]
max_long_edge = 1568                   # scale bigger images down to this; 0 never scales
max_bytes = 10485760                   # refuse an image whose base64 is bigger
detect_paths = true                    # attach image files named in a task or a comment
```

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `model` | none | `provider/model`. Also `-m` or the `UMBRA_MODEL` environment variable. A bare `claude-...` name means the `anthropic` provider. |
| `models` | [] | Either a list of `provider/model` strings, or one `[models.<name>]` table for each named model with `provider`, `model` and an optional `label`. The `/model` picker in the fullscreen view and an editor's model picker over ACP offer these, after `model`. `-m`, `UMBRA_MODEL` and `model` accept a name from a `[models.<name>]` table. See [editors and ACP](acp.md). |
| `mode` | `confirm` | `confirm` asks before each command, `yolo` never asks, `human` lets you type the commands. |
| `action_format` | `tools` | `tools` uses native tool calls; `text` asks for one fenced block per reply. |
| `finish` | `reply` | How a turn ends. `reply`: a reply with no command ends the turn and your next message continues the conversation, as in Claude Code; the model is given your words as they are and decides from them how much work to do. `submit`: mini-swe-agent's behavior, where the task is framed as an issue, every reply must run a command, and the run ends when a command prints `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT`. A mini-swe-agent YAML config sets `submit`. `--finish` sets it for a run. |
| `step_limit` | 0 | Stop after this many model calls. |
| `cost_limit` | 0 | Stop once the run has cost this many dollars. 0 means no limit. In a terminal Umbra asks whether to raise the limit. |
| `wall_time_limit_seconds` | 0 | Stop after this many seconds. |
| `max_consecutive_format_errors` | 3 | End the run after this many unusable replies in a row. |
| `edit_tool` | true | In tool mode with a local environment, offer the `edit` tool beside `bash`: an exact replacement of `old_text` by `new_text` in an existing file. `old_text` must match once unless `replace_all` is true, and the file keeps its line endings, encoding and byte order mark. New files are still written with `bash`. Off, the model has `bash` alone and edits with `sed` or a heredoc. |
| `edit_tool_append_hint` | false | The `edit` tool's description also says to add lines at the end of a file with `bash`, so a request to append is not done by replacing a line in the middle of the file. |
| `compact_empty_result` | true | A command result with return code 0 and no output is sent as one short line, `{"returncode": 0, "output": ""}`, with no line breaks or indentation. A result with output, a changed file list or a folder name is sent in full. |
| `text_tool_call_check` | true | In tool mode, a reply with no tool call whose text holds tool call markup, both `<tool_call>` and `<function=`, is sent back to the model as a format error, so the calls it wrote as text are sent again as tool calls. Without it, such a reply ends the turn and nothing in it runs. |
| `repeat_notice_after` | 3 | When this many replies in a row in one turn each hold one `bash` call with the same command, once every run of digits is replaced, and each result has return code 0 and at most 200 characters of output, the last result ends with one more line: "If the next commands do not depend on each other's output, send them as several tool calls in one reply." Once per turn. The line is kept in the history, so a resumed session sends the same text. 0 turns it off. |
| `batch_commands` | false | In tool mode, add a line to the system prompt that asks the model to send commands that do not depend on each other, such as reading three files, as several tool calls in one reply, and to send every edit and file write it already knows in one reply, followed by the command that checks them. Umbra runs the calls of one reply in order. |
| `windows_temp_note` | false | On Windows, add a line to the system prompt: Windows programs do not see Git Bash's `/tmp`, so a script written there runs with its Windows path, for example `node "$(cygpath -w /tmp/x.mjs)"`. |
| `scratch_folder` | false | Give each session a scratch folder beside its session file, named like the session file with `.scratch` in place of its extension, and add a line to the system prompt that asks the model to put helper scripts, backups and other files it makes for itself there, instead of in the project or in `/tmp`. The prompt names the folder with forward slashes, a form Git Bash and Windows programs both read. Umbra keeps the folder after the session ends. Only with a local environment. |
| `test_failure_note` | false | Add a line to the system prompt that asks the model to read a test failure in one command, showing enough of the output, instead of running the tests again with another filter. |
| `requirement_check` | `auto` | How the model is asked to check each requirement of the request before its final reply. `auto` is `off` for the Anthropic provider and `short` for every other provider, including a Claude model reached through an OpenAI compatible endpoint. On Claude Haiku 5.5 the `short` message cost about a third of the output tokens of the hard tasks and did not raise the pass rate. `prompt` adds one line to the system prompt: read the request again, run a command that checks each requirement it states, and never change a test's expected value to match the code. `message` sends one short message, once per turn, when the model ends a turn in which it changed files and the request has a list of five or more numbered or bulleted items. `short` sends one short message, once per turn, when the model ends a turn that changed files within `requirement_check_max_requests` model calls, asking it to try inputs that the rules of the request decide but its examples and tests do not show. Only with `finish = "reply"` and a local environment. |
| `requirement_check_max_requests` | 10 | With `requirement_check = "short"`: the most model calls a turn may have used for the message to be sent. |
| `requirement_check_wording` | `changed_only` | With `requirement_check = "short"`: the wording of the message. `probe` sends "Before you finish, try inputs that the request's rules decide but its examples and tests do not show. Run them against your code and fix any result the rules do not allow." `nearest` sends "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." `unrun` sends the `nearest` text with "inputs its rules decide that you have not run yet" in place of "inputs its rules decide but its examples do not show". `mirror` sends "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and each invalid input it names repeated in every other part of the input. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." `count` sends "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and at least five invalid inputs the request does not name. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow." `count_new` sends the `count` text when the turn created a source file, one listed as new in a command's changed files, and the `nearest` text otherwise. `changed_only` sends the `nearest` text when the turn created a source file, and otherwise "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name. Fix a result the rules do not allow only in a file you already changed, and report any other." `changed_names` sends the `nearest` text when the turn created a source file, and otherwise the `changed_only` text followed by "Then compare every name the request spells out with the name you wrote." `changed_listed` sends the `nearest` text when the turn created a source file. Otherwise it sends the `changed_only` text, and when the turn added lines to a code file that define a test (a `def`, `function`, `fn`, `func` or `class` whose name starts with `test`, or any of them in a test file such as `test_x.py`, `x.test.js` or a file in a `tests` folder), it adds "You added these test names in this turn: " with up to 20 of the names, then "Compare each one with the name the request spells out for it." |
| `requirement_check_thinking` | `first_off` | With `requirement_check = "short"`: how the replies after the message think. `first_off` sends the reply right after it with thinking off, so the check itself costs no reasoning tokens. `off` sends every reply until the turn ends with thinking off. A server that ignores `enable_thinking` thinks as usual. |
| `requirement_check_code_only` | true | With `requirement_check = "short"`: send the message only when the turn changed a source code file, one whose extension is `js`, `mjs`, `cjs`, `ts`, `tsx`, `jsx`, `py`, `rb`, `go`, `rs`, `java`, `kt`, `c`, `h`, `cc`, `cpp`, `hpp`, `cs`, `php`, `swift`, `sh`, `ps1`, `lua` or `pl`. A turn that only wrote data or text files gets no message. |
| `confirm_exit` | true | When a turn ends in a terminal, wait for the next message instead of exiting. |
| `fullscreen` | true | Open on the terminal's alternate screen, the way Claude Code's fullscreen mode does: the shell's earlier output is not in view or in the scrollback, the transcript scrolls with PageUp, PageDown and the mouse wheel, and the shell's screen comes back when Umbra exits. Only when stdin and stdout are terminals and the run is not `--quiet`. `--no-fullscreen` or `UMBRA_FULLSCREEN=0` prints inline instead. |
| `mouse` | true | Turn on mouse reporting in the fullscreen view, so a click works on the header, the command groups and the status bar, and a drag selects text and copies it to the clipboard. `mouse = false`, `--no-mouse` or `UMBRA_MOUSE=0` turns it off anywhere: the terminal then selects text itself and everything is done with the keyboard. In a classic Windows console window (conhost, a visible console window) `mouse` is off by default and quick edit stays on, so a drag selects text with the console's own selection; `UMBRA_MOUSE=1` turns the mouse on there. Windows Terminal and other pseudoconsole terminals get the mouse. |
| `syntax_highlight` | true | Color the code in fenced code blocks of replies by the fence's language, and the shell command of an expanded command run. Umbra reads Rust, Python, JavaScript and TypeScript, Go, C and C++, Java, Kotlin, C#, Swift, Ruby, PHP, shell, PowerShell, SQL, JSON, TOML, YAML, CSS, Lua, HTML and XML, and diff. A fence with no language or another language is drawn without colors. The colors are the 16 basic terminal colors, so they follow the terminal's theme. |
| `updates.check` | true | Look for a newer Umbra release when an interactive session starts in the fullscreen view, at most once every `updates.interval_hours`. The answer is kept in `~/.umbra/update.json`. When a newer release exists, a prompt above the input line offers **Install and restart**, **Remind me tomorrow** and **Skip this version**. Install downloads the release archive for this machine, checks it against the release's `SHA256SUMS`, replaces the binary (or runs `brew upgrade` for a Homebrew install), and starts the new binary with `--resume` on the same session. `UMBRA_UPDATE_CHECK=0` turns the check off. `umbra update` checks and installs from any terminal. |
| `updates.interval_hours` | 24 | Hours between two update checks. |
| `sessions.auto_title` | true | After the first turn, in a terminal, Umbra sends one small request to the session's model for a title of at most 6 words and a one sentence summary, and saves both in the session list. Until then the title is the first line of the first prompt. A compaction summary replaces the summary. `sessions.auto_title = false` turns the request off. |
| `usage.enabled` | true | Show the weekly usage bar in the status bar when the active provider uses a Claude login. Umbra polls `https://api.anthropic.com/api/oauth/usage` with the Claude Code login token at most every 180 seconds and waits longer after an HTTP 429. `usage.enabled = false` turns the polling and the bar off. |
| `mcp.defer_tools` | `auto` | `auto` sends MCP tools by name only, with a `tool_search` tool that loads their definitions, when the definitions would take more than `mcp.defer_ratio` of the context window. `always` and `never` force it. Loaded tools are sent with every later request and loaded again on `--resume`. |
| `mcp.defer_ratio` | 0.1 | The share of the context window the MCP tool definitions may take before `auto` defers them. |
| `status_bar` | true | Draw the status bar under the output in a terminal: how full the context window is, the agent time, the cost, the model, the weekly usage, and a box with the number of MCP servers that failed. `--no-status-bar` or `UMBRA_STATUS_BAR=0` turns it off for a run. |
| `banner` | true | Draw the umbra banner when a run starts in a terminal: the logo with "by Black Rainbow Labs" under it, the version, the model, the folder, the mode, how many skills were found, and the state of the MCP servers. In the fullscreen view the header is the first block of the transcript and its rows are drawn from live state. The logo's stripes appear one at a time over about 1.4 seconds; `UMBRA_BANNER_ANIMATION=0` shows the finished logo at once. The logo goes beside the text when both fit, above the text when only the logo fits, and is left out in a terminal narrower than about 64 columns. It uses 24 bit color when `COLORTERM` is `truecolor` or `24bit`, and the nearest of the 256 colors otherwise. Never drawn into a pipe or with `--quiet`. `UMBRA_BANNER=0` turns it off and `UMBRA_BANNER=1` draws it into a pipe. |
| `verbose` | false | Print every detail of a run: the step number and cost before each reply, command output up to 2000 characters instead of the first 10 lines, the whole text of a format error, and the context warning every time compaction cannot help instead of once. `--verbose` turns it on for a run. |
| `whitelist_actions` | empty | Regexes matched at the start of a command. A match runs without asking in confirm mode. |
| `environment.timeout` | 120 | Seconds before a command and everything it started is killed. The model can give one command another timeout with the `timeout` argument of `bash`. |
| `environment.max_timeout` | 600 | The most seconds the model may give one command with the `timeout` argument. |
| `environment.persistent_shell` | true | Local bash only: each command starts in the folder and with the exported variables the previous command ended with. `false` starts every command fresh. |
| `environment.workspace_guard` | `block` | Local only. Before a command runs, Umbra looks at the paths its text names. A path outside the working directory is refused with `block`: the command does not run, and the model is told which path it named and to work inside the working directory. `ask` asks you first in confirm mode and refuses in yolo mode or without a terminal. `off` runs every command. After each command, a shell that ended in an outside folder is moved back to the working directory and the model is told. The working directory, the temp folder, `~/.umbra`, the program folders (`C:/Program Files`, `C:/Windows` and the Git folder on Windows; `/usr`, `/bin`, `/etc` and the like elsewhere), the folders on PATH, `environment.allowed_paths`, and any path you typed in a message are allowed. The check reads the command's text, so a command that builds a path while it runs is not stopped. It keeps the model from searching your disk; it is not a sandbox. |
| `environment.show_cwd` | true | Local only. When the shell is in a folder below the working directory after a command, the command's result gets one more field, `"cwd"`, with that folder as a path from the working directory, for example `"cwd": "notes"`. At the working directory itself the field is left out, so most results do not change. With a Claude model, when a command moves the shell to a different folder, its output also ends with a sentence that gives the full path, for example `[The shell is now in /c/work/notes, not the working directory. Later commands start there, and relative paths in them are relative to it.]`, or says the shell is back in the working directory. The field is kept in the session journal, so a resumed session sends the same text. |
| `environment.change_summary` | true | Local only. A command's result lists the files the command changed in the working directory, in a field `"changed"`: `A path` for a new file, `D path` for a deleted one, and `M path` with how many lines changed, were added or were removed and at which line numbers (the first five runs of lines, then `and N more`), and whether the line endings, the byte order mark or the final newline changed, for example `"M Makefile: 1 line added at line 1744; line endings LF -> CRLF on 1743 lines"`. Lines are compared without their line ends, so a change of line endings is listed on its own. At most 8 files are listed, then `and N more`. A file over 256 KB, or a binary file, is listed with no counts. `.git`, `node_modules`, `target`, `.venv` and `__pycache__` are not read. A working directory with more than 5,000 files turns the list off for the session. The field is left out when nothing changed, and it is kept in the session journal. |
| `environment.unseen_text_check` | true | Local only, with `environment.change_summary`. When a command adds a run of non ASCII characters to a changed file, and the run is not in the file before, in any message you sent or in any command output so far, the file's entry ends with the run and its code points as read from the file, and with the closest text in your messages when one shares at least half of its characters, for example `"M locales.json: 1 line changed at line 2; the file's bytes have new text \"語誀と地域\" (U+8A9E U+8A80 U+3068 U+5730 U+57DF), which appears nowhere in the task, the file before or any output so far; the closest text in the task is \"言語と地域\" (U+8A00 U+8A9E U+3068 U+5730 U+57DF)"`. A miscopied character in text the model typed can then be checked against the request. At most five runs are named for a file. |
| `environment.change_summary_skip_appends` | true | Local only, with `environment.change_summary`. The list leaves out a file when the command contains `>>` and the file's name, and the command only added whole lines at the end of the file, in the file's own line ending. A command such as `echo step 20 >> log.txt` then gets no `"changed"` field. An entry that names new non ASCII text is always kept. |
| `environment.command_file` | true | Local bash and the shells like it only. Each command is written to a script file in the system temp folder, the shell runs that file, and the file is removed when the command ends. With `false`, the command text is passed after `-c`, and Git bash on Windows cuts that argument at about 8,170 characters and turns two backslashes in a row into one, so a file written with a long heredoc ends partway through and `a\\|b` arrives as `a\|b`. |
| `environment.output_code_page` | false | Local only. A line of command output that is not valid UTF-8 is decoded with the system's ANSI code page on Windows (1252 on an English system). Python on Windows writes to a pipe in that code page, so with `false` a script that prints `é` shows U+FFFD in its place, and the model never sees the letter. Lines that are valid UTF-8 are not changed, and other systems always decode the output as UTF-8. |
| `environment.output_limit_chars` | unset | Unset, it is 20000 for the Anthropic provider, so a file of up to 20,000 characters takes one read, and 10000 for every other provider. The most characters of a command's output the model is shown: half from the start and half from the end, with the number of characters left out between them. At 20000 or more the system prompt asks the model to read a file whole with `cat` when it is under about one line for every 40 characters of the limit, rounded down to a hundred lines (500 lines at 20000, 1000 at 40000), and a longer one in parts of a few hundred lines. Umbra itself keeps at most 1 MB from each end of every output. |
| `environment.allowed_paths` | empty | More folders the workspace guard allows, such as `["~/shared/data"]`. |
| `environment.shell` | bash | The program and flags that run a command string, such as `["zsh", "-c"]`. |
| `providers.<name>.*` | see [models](providers.md) | Endpoints, keys, token limits and prices. |
| `sources.<name>` | true | Read that tool's files. `--no-source <name>` turns one off for a run. |
| `instructions.max_bytes` | 262144 | Stop adding instruction files after this many bytes. |
| `skills.disabled` | empty | Skill names to leave out. |
| `mcp.only`, `mcp.disabled` | empty | Which MCP servers to start. `--mcp a,b` and `--no-mcp` do the same for one run. The `/mcp` panel with "all sessions" selected, the checkboxes in the MCP section of `/config`, and `umbra mcp enable <name>` and `umbra mcp disable <name>` change both lists for you. |
| `compaction.enabled` | true | Compact the history when it nears the context window. `--no-compact` turns it off for one run. |
| `compaction.context_window` | 0 | The window in tokens. 0 asks the provider (llama.cpp's `/props`, a server's `/models`) or uses the built in table. `--context-window <tokens>` sets it for one run. |
| `compaction.*` | see above | When to compact and how much to keep. See [compaction](architecture.md#compaction). |
| `memory.enabled` | true | Keep earlier sessions in a searchable store and add what matches each message to it. `--no-memory` turns it off for one run. |
| `memory.*` | see [memory](memory.md#settings) | When a block is added, how much it holds, the notes pass and the search. |
| `plan.guard` | `enforce` | What Umbra does while a session is planning. `enforce` refuses the `edit` tool and every command that writes files, with a result that starts with `Refused while planning.` `prompt` only asks the model in its message not to change files. See [Plan mode](modes.md#plan-mode). |
| `plan.tracking` | `off` | How Umbra keeps the plan in view while the work runs. `off` adds nothing. `checklist` asks for the plan as a `- [ ]` checklist and sends the approved plan again every `plan.remind_every` model requests while the work runs. After a compaction, Umbra sends the plan again so the shorter context keeps it. |
| `plan.remind_every` | 8 | The number of model requests between two reminders when `plan.tracking` is `checklist`. |
| `images.max_long_edge` | 1568 | Images whose long edge is bigger are scaled down to it. 0 never scales. |
| `images.max_bytes` | 10485760 | Images whose base64 text is bigger are refused. |
| `images.detect_paths` | true | Attach PNG, JPEG, GIF and WebP files whose paths are typed in a task, a follow up task or a comment. |
| `providers.<name>.stream` | true | Stream replies, so Ctrl+C stops the server generating. For Anthropic it also lets `max_tokens` be the model's largest output. |
| `providers.<name>.reasoning_budget` | unset | OpenAI compatible servers: the most reasoning tokens one reply may spend, sent in `providers.<name>.reasoning_budget_field` (`thinking_budget` by default). Must be below `max_tokens`. See [a reasoning budget for one reply](providers.md#a-reasoning-budget-for-one-reply). |

`UMBRA_FORCE_INTERACTIVE=1` treats a piped stdin as a terminal, so a script or a test can type into
Umbra's prompts.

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

## Editing settings from the command line

Every setting in this file can be read and changed with `umbra config`, which uses the same parser
and the same file writer as the modal, so comments in the file are kept.

| Command | What it does |
|---|---|
| `umbra config` | Prints the merged config |
| `umbra config list [prefix]` | Every setting with its value, the file it comes from (`default`, `user`, `project`) and what it does. `--json` prints JSON. |
| `umbra config get <key>` | One value, such as `umbra config get compaction.trigger_ratio` |
| `umbra config set <key> <value>` | Sets a value in `~/.umbra/config.toml`. Lists are comma separated, maps are `k=v, k=v`, and a percent setting takes `70` for 70%. A value of the wrong kind is refused and the file is left as it was. |
| `umbra config unset <key>` | Removes the key, so the default or another file applies |
| `umbra config path` | The file `set` changes |

`--project` makes `set`, `unset`, `path` and `list` use `<project>/.umbra/config.toml`, and `--cwd`
names the folder. A change applies to the next session; `umbra session` changes a running one.

## Editing settings in the terminal

`/config` in the fullscreen view opens a configuration modal with a list of sections on the left and
the fields of the selected section on the right. Every setting in this file is a field in it.

| Key | What it does |
|---|---|
| Up, Down | Move between sections or fields |
| Tab | Switch between the section list and the fields |
| Enter or Space | Edit the selected field |
| Ctrl+S | Save. Only the changed keys are written, and the comments and the key order in the file are kept. |
| Ctrl+T | Switch between the user file `~/.umbra/config.toml` and the project file `<project>/.umbra/config.toml` |
| Esc | Close. When there are unsaved changes, Umbra asks whether to save or discard them. |

The MCP section lists every server found, each with a checkbox and the file it came from, in place
of text fields for `mcp.only` and `mcp.disabled`. Space turns a server on or off for every session,
Ctrl+S writes the lists to the chosen file, and the running session turns the changed servers on
or off at once.

Each provider has a Test button. It checks the credentials, checks that the server answers, and
sends a "Say hello." completion. See [models](providers.md#testing-a-provider).

## Templates

The prompts are [minijinja](https://github.com/mitsuhiko/minijinja) templates, a Rust version of
Jinja. An undefined variable is an error, as in mini-swe-agent, so a typo shows up at once.

| Template | Variables |
|---|---|
| `system`, `instance` | `task`, `system`, `release`, `version`, `machine`, `cwd`, `shell`, `timeout`, `model_name`, `action_format`, `instructions` (path, source, scope, content), `skills` (name, description, path, source), `mcp_tools` (qualified_name, description, input_schema), `mcp_instructions`, `n_model_calls`, `model_cost`, `elapsed_seconds`, `unattended` (true when stdin is not a terminal and the run is not an ACP session), `provider_kind` (`anthropic`, `openai` or `replay`) |
| `observation` | all of the above plus `output.output`, `output.returncode`, `output.exception_info` |
| `format_error` | `error`, `actions`, `finish_reason`, `has_tool_calls` |
| `compact_summary` | the `system` variables plus `focus`, the text after `/compact` |
| `compact_resume` | the `system` variables plus `summary`, the text the model wrote |

The built in templates are in `src/templates/`. `umbra prompt "<task>"` shows exactly what a task
would receive.
