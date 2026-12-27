# Architecture

This page shows how the Umbra code is arranged and which files hold each feature. It is for someone
who wants to change Umbra. Each user page explains what a feature does, and this page links to it
from the table in [Where to find the code for a feature](#where-to-find-the-code-for-a-feature).
[Repository and building](repository.md) lists the folders and the tests, and
[the glossary](glossary.md) explains the words this page uses.

Umbra is one binary. The code is split into four layers, and each layer only calls the layers
below it.

```mermaid
flowchart TD
    MAIN[main.rs] --> CLI[cli.rs]
    CLI --> SVC[services]
    UI[ui<br/>the fullscreen view] --> SVC
    SVC --> REPO[repositories<br/>read and write files]
    SVC --> MOD[models<br/>plain data]
    REPO --> MOD
    SVC --> UTL[utils<br/>small helpers]
    UI --> UTL
```

| Layer | Folder | What lives there |
|---|---|---|
| Entry | `src/main.rs`, `src/cli.rs` | `main.rs` starts the process and `cli.rs` reads the command line. Both hand the work to a service. |
| UI | `src/ui` | The fullscreen view: the list of blocks, the frame and its hit map, markdown, the header, the overlays and text selection. It reads state from the services and sends events and commands back to them. |
| Services | `src/services` | The agent loop and everything it talks to: models, shells, MCP servers, templates, memory, hooks, the person at the keyboard. |
| Repositories | `src/repositories` | Everything that reads or writes files. Each loader takes a `DiscoveryContext` (home folder, working folder, project root, enabled sources) and returns models. |
| Models | `src/models` | Plain data with no behavior: `Message`, `Action`, `Observation`, `UmbraConfig`, `Skill`, `InstructionFile`, `McpServerDefinition`, `Trajectory`, the settings schema. |
| Utils | `src/utils` | Small helpers with no knowledge of the agent: paths, frontmatter, variable expansion, HTTP, terminal output. |

## What `run_service` puts together

`src/services/run_service.rs` builds a run from the command line. It loads the configuration, asks
`context_service` for what is on disk, builds the provider, the environment, the MCP manager, the
hooks and memory, and then starts the agent.

```mermaid
flowchart TD
    RUN[run_service] --> CFG[config_repository]
    RUN --> CTX[context_service]
    RUN --> PROV[providers]
    RUN --> ENV[environment]
    RUN --> MCP[mcp]
    RUN --> HOOKS[hooks]
    RUN --> MEM[memory]
    RUN --> AGENT[agent_service]
```

`context_service` gathers four kinds of file through four repositories.

```mermaid
flowchart LR
    CTX[context_service] --> INS[instruction_repository]
    CTX --> SKL[skill_repository]
    CTX --> CMD[command_repository]
    CTX --> MCF[mcp_config_repository]
```

`inspect_service` serves the listing commands (`umbra instructions`, `umbra skills` and the others)
from the same repositories.

## One run, start to finish

```mermaid
sequenceDiagram
    participant CLI
    participant Run as run_service
    participant Ctx as context_service
    participant MCP as McpManager
    participant Agent
    participant Model as Provider
    participant Shell as Environment
    CLI->>Run: options and task
    Run->>Run: load and merge config files
    Run->>Ctx: load instructions, skills, commands, MCP definitions
    Run->>Run: expand /command or /skill in the task
    Run->>MCP: start every server on its own thread (30 s limit)
    Note over Run,MCP: at a terminal Umbra does not wait;<br/>with no terminal it waits until the servers settle
    Run->>Agent: provider, environment, MCP, template variables
    Agent->>Agent: render system prompt and task message
    loop each step
        Agent->>Model: messages and tools
        Model-->>Agent: reply
        Agent->>Shell: bash command
        Shell-->>Agent: output and return code
        Agent->>MCP: or an MCP tool call
        MCP-->>Agent: tool result
        Agent->>Agent: append observations, save the journal
    end
    Agent-->>Run: exit status and final answer
    Run-->>CLI: exit code 0 for Replied or Submitted, 130 for Interrupted, 1 otherwise
```

## Inside the agent loop

`src/services/agent_service.rs` holds the loop. These services are the ones it calls.

```mermaid
flowchart TD
    AGENT[agent_service] --> PROMPT[prompt_service<br/>Jinja templates]
    AGENT --> PARSE[action_parser]
    AGENT --> ASK[interaction_service<br/>confirm prompt and output]
    AGENT --> COMPACT[compaction_service]
    AGENT --> PROV[providers]
    AGENT --> ENV[environment]
    AGENT --> MCP[mcp]
    AGENT --> HOOKS[agent_hooks]
    AGENT --> JOURNAL[journal_repository]
```

How a step ends is in the diagram under [How a step ends](#how-a-step-ends). The agent reports what
it does to a front end through `src/services/agent_events.rs`. The terminal prints the run itself.
The ACP server and the fullscreen view each supply a handler for these events
(`services/acp/events.rs` and `services/terminal_events.rs`).

## Where to find the code for a feature

| Feature | Code | User page |
|---|---|---|
| The agent loop and the tools | `services/agent_service.rs`, `services/action_parser.rs`, `services/prompt_service.rs`, `services/edit_tool_service.rs` | [How it works](how-it-works.md) |
| The terminal view | `src/ui/`, `utils/screen.rs`, `utils/keys.rs`, `utils/status_bar.rs`, `utils/banner.rs` | [The terminal view](terminal.md) |
| Slash commands | `services/command_service.rs`, `ui/actions.rs`, `ui/completion.rs` | [Slash commands](slash-commands.md) |
| Replies drawn as markdown, math and diagrams | `ui/markdown.rs`, `ui/math.rs`, `ui/mermaid/`, `ui/highlight.rs` | [How replies are drawn](rendering.md) |
| Confirm, yolo and human mode | `services/interaction_service.rs`, `services/agent_service.rs` | [Modes](modes.md) |
| Where commands run | `services/environment/`, `utils/process.rs`, `utils/output_text.rs` | [Where commands run](environment.md) |
| The workspace guard | `services/workspace_guard_service.rs` | [Where commands run](environment.md) |
| The change summary | `services/change_summary_service.rs` | [Where commands run](environment.md) |
| Sessions and resume | `repositories/journal_repository.rs`, `repositories/session_repository.rs`, `services/session_service.rs`, `services/session_title_service.rs` | [Sessions](sessions.md) |
| Ctrl+C and steering | `utils/interrupt.rs`, `utils/process.rs`, `services/interaction_service.rs` | [Ctrl+C and steering](interrupting.md) |
| Images | `services/image_service.rs`, `models/image.rs` | [Images](images.md) |
| Compaction | `services/compaction_service.rs`, `models/compaction.rs` | [Long sessions and compaction](compaction.md) |
| Memory | `services/memory/`, `repositories/memory_repository.rs`, `models/memory.rs` | [Memory](memory.md) |
| Models and credentials | `services/providers/`, `models/model_catalog.rs`, `models/model_response.rs` | [Models and credentials](providers.md) |
| Local models | `services/providers/openai.rs`, `utils/tokens.rs` | [Local models](local-models.md) |
| Thinking effort | `models/effort.rs`, `services/providers/effort.rs` | [Thinking effort](effort.md) |
| Cost and usage | `services/providers/pricing.rs`, `services/usage_service.rs`, `utils/status_bar.rs` | [Cost and usage](cost.md) |
| Where files are found | `repositories/instruction_repository.rs`, `repositories/skill_repository.rs`, `repositories/command_repository.rs` | [Where files are found](discovery.md) |
| Skills | `repositories/skill_repository.rs`, `utils/frontmatter.rs` | [Skills](skills.md) |
| MCP servers | `services/mcp/`, `repositories/mcp_config_repository.rs`, `services/mcp_settings_service.rs`, `services/tool_search_service.rs` | [MCP](mcp.md) |
| Hooks | `services/hooks/`, `services/agent_hooks.rs`, `repositories/hook_repository.rs`, `models/hook.rs` | [Hooks](hooks.md) |
| The finish check | `services/finish_check_service.rs` | [How it works](how-it-works.md) |
| Long command output | `services/output_spill_service.rs` | [How it works](how-it-works.md) |
| Configuration and settings | `models/config.rs`, `models/settings_schema.rs`, `repositories/config_repository.rs`, `services/settings_service.rs` | [Configuration](configuration.md) |
| Prompt templates | `src/templates/`, `services/prompt_service.rs` | [Prompt templates](templates.md) |
| The command line | `cli.rs`, `services/cli_service.rs`, `services/control_service.rs` | [Command line](command-line.md) |
| Setup and updates | `services/setup_service.rs`, `services/update_service.rs`, `ui/overlay/update_prompt.rs` | [Getting started](getting-started.md) |
| Editors and ACP | `services/acp/` | [Editors and ACP](acp.md) |
| Usage statistics | `services/telemetry/`, `repositories/telemetry_repository.rs`, `models/telemetry.rs` | [Usage statistics and privacy](privacy.md) |
| Files Umbra keeps | `repositories/` | [Files Umbra keeps](files.md) |

## The fullscreen view

The fullscreen view in `src/ui` keeps the transcript as a list of typed blocks and not as printed
lines: the header, a user prompt, a reply (kept as markdown source), a group of commands, a notice,
and plain text. Each block lays itself out again when the width changes, and the layout is cached
for each block and width. Each frame lays out every row and builds a hit map from screen cells to
targets, so a click can open a command group, a header row, a status bar box or an item of an
overlay. `utils::screen` keeps the last frame written and writes only the rows that differ, inside
synchronized output, and nothing when no row differs. It writes the whole screen after a resize and
every two seconds. Over pipes (`UMBRA_FORCE_FULLSCREEN=1`, as the tests run it) every frame is
written whole. The input thread decodes keys, bracketed paste and SGR mouse reports, applies all the
keys of one read, and draws one frame for them. Keys go to the topmost overlay, or to the focused
element, or to the input line.

| File in `src/ui` | What it holds |
|---|---|
| `mod.rs`, `view.rs` | The state of the view and what keys and the mouse do to it: the input line with its history, the command popup, focus, the overlays, selection and copy. |
| `frame.rs`, `transcript.rs`, `block.rs` | Drawing one frame, the list of blocks, and how each block lays itself out at a width. |
| `header.rs`, `live.rs` | The header block, built at every frame, and the state other threads change that the frame reads: the MCP servers, the config, the commands the popup lists. |
| `markdown.rs`, `math.rs`, `mermaid/`, `highlight.rs` | Replies. See [How replies are drawn](rendering.md). |
| `selection.rs` | Mouse selection, kept in transcript positions so it stays on the same text while the transcript scrolls. |
| `actions.rs`, `completion.rs` | The built in commands the view runs itself, and the choices the command popup offers for a command's argument. |
| `rebuild.rs` | The transcript of a resumed session, built from its saved messages as the same blocks a live session makes. |

### The overlays

`src/ui/overlay/` holds the things drawn over the transcript that take the keyboard while they are
open.

| File | What it draws |
|---|---|
| `mod.rs` | The shared handling of keys and layout for every overlay. |
| `picker.rs`, `pickers.rs` | A list to choose from. `pickers.rs` builds the model, mode, skills and saved sessions pickers. |
| `mcp_panel.rs` | The MCP panel: a row for each server with a checkbox, its state and its tool count. |
| `config_modal.rs` | The configuration modal, with a section list and the fields of one section. |
| `update_prompt.rs` | The prompt that offers a newer release. |

### How the view is drawn and updated

- **Replies.** `ui::markdown` lays out a reply with `pulldown-cmark`, with tables, task lists,
  footnotes and math turned on. `ui::math` draws TeX. `ui::mermaid` draws a `mermaid` fence:
  flowcharts with the layered method (cycles broken, longest path layers, placeholders in the
  layers a long link crosses, ordering by the average position of neighbors), sequence diagrams and
  pie charts, on a grid that keeps lines as connection bits so crossings and corners get the right
  box character. `ui/highlight.rs` colors fenced code blocks and the shell command of an expanded
  run: each language is a table read by one small lexer.
- **The header.** The banner is built from the logo's pixels once for each set of values, width and
  reveal step, and kept. The logo writes a color code only where the colors change.
- **Redraw ticker.** A thread wakes every 100 ms and redraws only while something changes with
  time: a command is running, the agent is working, an MCP server is starting or the logo is being
  revealed. Otherwise it waits and uses no CPU.
- **Agent events.** The agent loop sends `action_started`, `action_finished` and `action_not_run`
  events to the view. Each `Observation` has `started_at` and `duration_ms`, which the trajectory
  keeps in the message `extra` and an old trajectory can leave out. Consecutive commands form one
  group with the header `Ran N shell commands` and the time as `m:ss`. A reply with text closes the
  open group.
- **Mouse and selection.** With mouse reporting on, a plain drag selects text. Umbra draws the
  selection in reverse video, keeps it in transcript coordinates, and copies it on release with an
  OSC 52 write and the system clipboard (`utils/clipboard.rs`: the Windows clipboard API, `pbcopy`,
  or `wl-copy`, `xclip` or `xsel`). A double click selects a word and a triple click a row.
  `mouse = false`, `--no-mouse` and `UMBRA_MOUSE=0` send no mouse modes. In a classic Windows
  console window (conhost) `src/utils/terminal_mode.rs` detects the visible console window with
  `in_classic_console_window`, and `mouse_wanted` in `run_service` leaves the mouse off and quick
  edit on there unless `UMBRA_MOUSE=1` is set.
- **Work clock.** `WorkClock` in `services/work_clock.rs` adds up the time the agent works. It starts
  when a prompt goes to the agent or a confirm prompt is answered, and stops when a turn ends or a
  prompt waits for the person. The total is saved in the session as `work_seconds` and restored on
  resume.
- **MCP state.** `McpManager` starts each server on its own thread and keeps a state for each one:
  `Off`, `Starting`, `Ready` or `Failed`. The agent reads the tools of the ready servers before each
  model call. A stdio transport kills its child process when it is dropped, so a failed or disabled
  server leaves no process.
- **Layout and scrolling.** From the top: the transcript, the panel or popup rows, the input line,
  and the status bar on the last row. `View::scroll` counts transcript rows below the view.
  Expanding or collapsing a group keeps the toggled header on the screen row it was on, and every
  frame clamps `scroll` to the transcript's height.
- **Commands.** `command_service` holds the built in commands, the completion list of built in
  commands, custom commands and skills, and `handle_line`, which every prompt goes through, so a
  slash command works on the first prompt, on a follow up prompt and while the agent works. ACP uses
  the same list.
- **Usage and titles.** `usage_service` polls the Claude usage endpoint on its own thread.
  `session_title_service` makes the one small request that names a session.

The inline view and the quiet mode do not use `src/ui`. They print through `interaction_service`.

## Parts of the services layer

Each part below has a user page in the table above. This section names the files.

### Memory

`src/services/memory/` holds memory between sessions, and `memory_repository.rs` holds every SQL
statement it runs against the store file. `session.rs` ties the steps to one running session, and
every step returns quietly when it fails, because memory never stops a session.

| File | What it does |
|---|---|
| `index_service.rs` | Reads a session's journal and stores its text as search windows. It makes no model call. |
| `recall_service.rs` | One search over memory that serves the inject step, the `recall` tool and `umbra memory search`. |
| `block_service.rs` | Writes the memory block that the inject step appends to a user message. |
| `note_service.rs` | Short dated notes written by `/remember`, the `remember` tool and the extract step, and retired by `/forget`. |
| `extract_service.rs` | One model call at the end of a session that writes candidate notes, the same pass for earlier sessions still waiting for it, and the log of failed passes. |
| `rule_check_service.rs` | One short model call for each note written as a preference or a convention. |
| `secret_filter.rs` | Removes keys and tokens from text before it is stored. |
| `cli_service.rs` | `umbra memory`. |

### Effort

`models/effort.rs` is a table of the effort levels each model family takes and the field that carries
a level. `services/providers/effort.rs` writes a session's level into a copy of one provider's
settings, so no config file is written. `ui/completion.rs` offers the levels for `/effort`.

### Images

`services/image_service.rs` reads an image from a file the person names, from a path typed in a
prompt, or from an MCP tool result. It identifies the image by its bytes, scales it down when its
long edge is over the limit, and keeps it as base64 text in an `ImageData` from `models/image.rs`.
The providers convert the images of a message into their own request format. The `[images]` settings
are `ImagesConfig` in `models/config.rs`. The compaction token estimate counts one token for each
28 by 28 pixel patch of an image.

### Usage statistics

`services/telemetry/` decides from `UMBRA_TELEMETRY`, `CI`, the evals, cargo and `telemetry.enabled`
whether the process sends. `permission.rs` makes that decision, `payload.rs` builds the request
bodies as pure functions, `features.rs` holds the fixed lists of feature names, and `sender.rs`
posts the bodies. `main` starts it and finishes it, the agent counts each tool call and model
request, and `handle_line` counts slash commands. A thread posts the requests from spool files in
`~/.umbra/telemetry/` (`repositories/telemetry_repository.rs`), so a request that fails is sent by
the next start. A panic hook leaves `crash.txt` for `app_crash`. [Usage statistics and
privacy](privacy.md) lists the events.

### The workspace guard

`services/workspace_guard_service.rs` reads the text of a command before the local environment runs
it. A word counts as a path when it starts with `/`, `~`, `$HOME`, `%USERPROFILE%` or a drive letter
and colon, or when it is a plain word with a `..` part. The setting is `environment.workspace_guard`.
The check reads the command's text, so a command that builds a path while it runs is not stopped.
The same rules are written again in `evals/src/services/outsidePaths.mjs`, which the eval scorecard
uses.

### The finish check

`services/finish_check_service.rs` takes a fingerprint of the working folder (every file's path, size
and modification time) just before and just after each command. When the model ends its turn right
after a command that changed files, the agent sends one message that asks it to run the check that
proves the change. The settings are `finish_check` and `requirement_check`.

### Output spilling

`services/output_spill_service.rs` keeps the first and last 5,000 characters of an output longer
than 10,000 characters for the model, writes the whole output to a file next to the session's
trajectory, and names that file in the observation. The setting is `output_spill`.
`utils/output_text.rs` turns the bytes a command printed into text first.

### Tool search

`services/tool_search_service.rs` defers MCP tools. When the tool definitions would take a large
share of the context window, the model is sent only their names and a `tool_search` tool. A call
to `tool_search` loads the definitions it finds, and those tools go with every later request. The
settings are `mcp.defer_tools` and `mcp.defer_ratio`.

### The edit tool

`services/edit_tool_service.rs` replaces an exact piece of text in a file and leaves every other byte
as it was: the line endings, the encoding and the final newline stay. It is offered as a built in
tool of the `umbra` server, like `tool_search`, so the parsers, the confirmation prompt and the
action display treat it like an MCP tool. The settings are `edit_tool` and `edit_tool_append_hint`.

### The change summary

`services/change_summary_service.rs` walks the working folder before the first command of a session
and keeps each file's size and modified time, with the bytes of files up to 256 KB. After each
command it walks again and lists the files that differ in the command's result: `A` for a new file,
`D` for a deleted one and `M` for a changed one. A folder with more than 5,000 files turns the list
off for the session. The setting is `environment.change_summary`.

### Setup and settings

`services/setup_service.rs` runs `umbra setup`: it chooses a model, saves it in
`~/.umbra/config.toml` and checks that the model answers. Editors run it as `umbra acp --setup`.
`models/settings_schema.rs` is a table of every setting: its section, how it is edited and when a
change takes effect. A test fails when a key of the default config has no entry.
`services/settings_service.rs` reads a setting's value and where it came from, turns typed text into
a value, tests a provider, and saves changes with `toml_edit`, so comments and key order stay. The
configuration modal, `umbra config` and `umbra mcp enable` all use these.

### The ACP server

`services/acp/` is `umbra acp`. `mod.rs` reads stdin on one thread, answers what needs no agent
(`initialize`, `authenticate`, `session/list`, `session/set_mode`, `session/close`) and sets a
session's cancel flag on `session/cancel`. Everything that needs an agent goes to that session's own
thread in `session.rs`. `wire.rs` writes one JSON-RPC message for each line on stdout and matches
the answers to the requests Umbra sends to the editor. `content.rs` converts between ACP's content
blocks and Umbra's, and `events.rs` sends the agent events as `session/update` notifications and
asks permission in confirm mode. The design is in
[the ACP distribution design document](../tasks/umbra-acp-distribution-tdd.md).

## Umbra's command line and the running session

`cli_service` gives every setting and built in command a command line form, so the agent can change
Umbra with a shell command. `umbra config get/set/unset/list` uses the settings schema, the parser
and the `toml_edit` writer the configuration modal uses. `umbra mcp enable` and `disable` change
`mcp.only` and `mcp.disabled` through `mcp_settings_service`, which the `/mcp` panel and the modal
call too.

`umbra session` reaches a running session through `control_service`. While a terminal session
runs, it keeps `~/.umbra/control/<session id>/` with `state.json` (model, mode, MCP servers,
process id) and `requests.jsonl`. Each command the agent runs gets `UMBRA_CONTROL_DIR`,
`UMBRA_SESSION_ID` and `UMBRA_BIN` in its environment. `umbra session model x` appends a line to
`requests.jsonl`. Before every model call the agent renames the file, reads it and applies each
line as the fullscreen view's own request would be applied. The folder is removed when the session
ends, and a folder whose process is gone is removed by the next session. ACP sessions do not have a
control folder, because one ACP process serves many sessions.

The reply style system prompt names the running binary (`umbra_bin`) and lists these commands, so
the agent uses them when asked to change a setting, a model or an MCP server.

## Updates

`services/update_service.rs` checks `https://api.github.com/repos/Black-Rainbow-Labs/umbra/releases/latest`
at most once every `updates.interval_hours`, on a background thread of an interactive fullscreen
session, and keeps the answer in `~/.umbra/update.json`. A newer version opens the update prompt
(`ui/overlay/update_prompt.rs`) above the input line once the agent is idle. **Install and restart**
sends `/update`. The agent saves the session, downloads `umbra-<target>.tar.gz` (or `.zip`) and
`SHA256SUMS` from the release, checks the SHA-256, unpacks with the system `tar`, runs the new
binary with `--version`, and renames it over the running one (on Windows the old binary is renamed
to `umbra.exe.old` first and removed at the next start). A Homebrew install runs `brew upgrade`
instead. The run then ends with `NextSession::Restart`, and `run_service::restart_into` leaves the
fullscreen view and starts the new binary with `--resume <session id>` and this run's options: with
`exec` on Unix, and as a child whose exit code is returned on Windows. A failure at any step leaves
the old binary and the session as they were.

## The message list

Umbra keeps one list of `Message` values. Each has a `role` (`system`, `user`, `assistant`,
`tool` or `exit`), its text, any tool calls, and an `extra` object that only the trajectory file
uses. `exit` is a local marker that ends the loop and is never sent to a model.

Each provider converts the list into its own format just before sending it:

- **Anthropic**: system messages become the `system` field. Tool results become `tool_result`
  blocks in a user message. Messages with the same role in a row are joined. An assistant
  message is sent with the exact content blocks the API returned (kept in
  `extra.anthropic_content`), because current Claude models reject thinking blocks that were
  changed.
- **OpenAI compatible**: each message maps to one chat message. Tool call arguments are sent as
  JSON text.

## How a step ends

```mermaid
stateDiagram-v2
    [*] --> CheckLimits
    CheckLimits --> Exit: step, cost or time limit reached
    CheckLimits --> CheckSize
    CheckSize --> CallModel: under the trigger
    CheckSize --> Compact: over the trigger
    Compact --> CallModel
    CallModel --> Exit: model call failed after retries (ModelError)
    CallModel --> Parse
    Parse --> FormatError: no usable action
    FormatError --> Exit: third in a row (RepeatedFormatError)
    FormatError --> [*]: next step
    CallModel --> Compact: request too long
    Compact --> CallModel: once more with the summary
    Parse --> Confirm
    Confirm --> Rejected: person typed a reason
    Rejected --> [*]: next step
    Confirm --> Execute
    Parse --> Exit: reply style, a reply with no command (Replied)
    Execute --> Exit: a command printed the submit line (Submitted)
    Execute --> [*]: next step
    Exit --> FollowUp: Replied or Submitted in a terminal
    FollowUp --> [*]: person typed a new task
    FollowUp --> Done: person pressed Enter
    Exit --> Done
```

[How it works](how-it-works.md) explains each state from the user's side.

## Hooks

[Hooks](hooks.md) are commands the person configures that run at nine points of a session. Two
parts of the services layer implement them.

| File | What it does |
|---|---|
| `src/services/agent_hooks.rs` | The calls the loop makes. Each function belongs to one place in `agent_service.rs`: before the tool calls of a reply, after one call, when a turn would end, at a notification and at the compaction points. Each returns at once when the session has no hook for its event, so a session with no hooks runs as it did before hooks existed |
| `src/services/hooks/` | The hook runner, `HookRunner` in `mod.rs`. `setup.rs` loads the hooks and decides which project hooks may run, `trust.rs` hashes and records the approval of project hooks, `matcher.rs` matches a hook against a tool name, a command and a file path, `runner.rs` starts a hook process and reads its answer, `persistent.rs` keeps one process for a hook with `persistent = true`, `protocol.rs` reads a hook's exit code and stdout as an answer, `events.rs` has one function for each event and combines the answers of several hooks, `render.rs` writes the text the model reads, and `cli_service.rs` serves `umbra hooks` |

`src/models/hook.rs` holds the data: the events, a configured hook, the `[hooks]` settings, a hook's
answer and the record of one run. `src/repositories/hook_repository.rs` reads the `hooks` tables
of the config files, and the approval file `~/.umbra/trusted-hooks.json`.

`run_service.rs` builds the runner when it builds the agent. A terminal run asks once about
unapproved project hooks. A run with no terminal skips them, which includes `-t` and ACP, and
`--trust-project-hooks` runs them for one run. Each hook run is added to the `hooks` field of the
message it belongs to.

## Compaction

`services/compaction_service.rs` holds compaction, and `models/compaction.rs` holds the record of one
compaction. [Long sessions and compaction](compaction.md) explains when it runs and what each pass
does. The functions are arranged like this:

- `estimate_request_tokens` and the functions beside it estimate the size of a request: the size the
  provider reported for the last call, plus four bytes per token for the messages added since.
- `budget_for` turns the `[compaction]` ratios into token counts for one window, and
  `resolve_window` finds the window.
- `plan_mask` and `apply_mask` are the mask pass. `kept_first_end` and `mark_kept_first` keep the
  first part of the history.
- `find_cut` and `summarize` are the summary pass. It sends the history with the `compact_summary`
  template, and the rebuilt history carries the summary as a user message from `compact_resume`.
- `mask_record` and `summary_record` make the entries of `info.compactions` in the trajectory.

`agent_service.rs` calls these before each model call, and again once when a provider refuses a
request as too long. The summary call's cost is added to the run and it does not count as a step.
The design, the research behind it and the measurements are in
[the compaction design document](../tasks/umbra-compaction-tdd.md).

## Commands and their output

The local environment (`services/environment/local.rs`) runs each command as
`bash -c "exec 2>&1\n<command>"`, so stdout and stderr arrive in their original order as one stream.
Stdin is closed, so a command that waits for input ends instead of hanging. Two threads read the
pipes, so a large output never blocks the command. After `environment.timeout` seconds, or when you
press Ctrl+C, everything the command started is killed. On Linux and macOS that is the command's
process group. On Windows each command runs in a job object, and the job is terminated, followed
by `taskkill /F /T`. The job is needed because Git Bash starts a program such as `sleep.exe` from
a process outside bash's own process tree, so `taskkill /T` alone left it running. Commands and MCP
servers start in their own process group (`CREATE_NEW_PROCESS_GROUP` on Windows), so a Ctrl+C typed
in Umbra's terminal reaches Umbra and not them. `utils/process.rs` starts them.

On Windows, Umbra uses Git for Windows' `bash.exe`. It never uses `C:\Windows\System32\bash.exe`,
which would run the command inside WSL instead of on Windows. When no bash is found it falls back to
`cmd /C`.

`services/environment/docker.rs` starts `docker run -d <image> sleep 2h` once, runs each command with
`docker exec -w <cwd> <container> bash -lc`, and removes the container at the end of the run.
[Where commands run](environment.md) explains the settings and the timeouts.

## Ctrl+C

`utils/interrupt.rs` holds the Ctrl+C handler, and it only sets a flag. Each place Umbra waits checks
the flag every 100 ms: the model call (on a worker thread), the retry backoff, a running command, a
stdio MCP call and every prompt. Stdin is read by one background thread, so a prompt can stop
waiting too. Every tool call still gets a result, so the history stays valid for the Anthropic API,
which refuses a `tool_use` without its `tool_result`. A third Ctrl+C that Umbra has not handled exits
the process at once, in case the main thread is stuck somewhere that does not check the flag.
[Ctrl+C and steering](interrupting.md) explains what the person sees.

## Sessions

A session is one journal file, `~/.umbra/trajectories/<id>.traj.journal.jsonl`, identified by its
start time in milliseconds. A new session reserves its id by creating the empty index file, so two
sessions that start in the same millisecond get different ids.

| File | What it does |
|---|---|
| `repositories/journal_repository.rs` | Appends what changed to the journal after every step, and reads the journal back. |
| `repositories/journal_codec.rs` | Writes an assistant reply or a tool result as a compact record that leaves out the parts that can be built again from the rest. Each record is expanded again and compared with the message before it is written. |
| `repositories/session_repository.rs` | The index entries in `~/.umbra/sessions/<id>.json`, and reading a trajectory back. |
| `repositories/trajectory_repository.rs` | Writes the trajectory JSON file. |
| `services/session_service.rs` | Finds a session for `--resume` and `--continue`, loads its history and repairs a history that stopped in the middle of a step. |
| `services/session_title_service.rs` | The title and the one sentence summary. |
| `models/session.rs` | The index entry and what a trajectory records about itself. |

At the start of a session and at each turn end Umbra writes a small index entry. The entry holds the
folder, model, first task, title, summary, status, call count, cost, the MCP servers turned off and
the agent time, so `umbra sessions` and the resume picker can list sessions without reading journals
that may hold large images. [Sessions](sessions.md) explains saving, resuming, titles and export.

Resuming reads the messages, `info.model_stats`, `info.compactions` and `info.session` back, removes
the exit marker, and gives any tool call with no result one saying it was not run. The original
system prompt is kept, so the model sees the same start and the provider's prompt cache still
matches. Each resume is recorded in `info.session.resumes`. With `--fork` the history goes to a new
session and the old file is not touched.

## The trajectory file

The journal is the record Umbra writes after every step. The trajectory JSON is written only when it
is asked for: with `-o <file>` or the `output` setting it is written at each turn end, and
`umbra export <id>` writes it from the journal at any time. A trajectory JSON that is newer than the
journal, for example one a person edited, is still read in its place. The file is written through a
temporary file, so a crash leaves a complete record. Its fields follow mini-swe-agent's
`mini-swe-agent-1.1` format. This excerpt is from a run of Umbra 1.3.0 with the replay provider and
`-o`. The system message and the `changed` lists are shortened.

```json
{
  "info": {
    "model_stats": { "instance_cost": 0.0, "api_calls": 2, "input_tokens": 0, "output_tokens": 0, "compactions": 0, "cache_read_tokens": 0, "reasoning_tokens": 0 },
    "config": { "agent": {}, "environment": {}, "model": { "provider": "replay" }, "mcp_servers": [], "skills": 0, "instruction_files": [] },
    "umbra_version": "1.3.0",
    "exit_status": "Submitted",
    "submission": "",
    "compactions": [],
    "session": { "id": "1796593981639", "cwd": "/home/you/project", "model": "replay/script.json", "task": "add up 1 to 100", "started_at": 1796593981.6407917, "resumes": [], "title": "add up 1 to 100", "work_seconds": 0.0 }
  },
  "messages": [
    { "role": "system", "content": "You are Umbra, a coding agent. ..." },
    { "role": "user", "content": "add up 1 to 100", "extra": { "user_text": "add up 1 to 100" } },
    { "role": "assistant", "content": "Looking around.", "tool_calls": [{ "id": "replay_1_0", "name": "bash", "arguments": { "command": "echo 5050" } }], "extra": { "actions": [{ "command": "echo 5050", "kind": "bash", "tool_call_id": "replay_1_0" }], "cost": 0.0, "finish_reason": "tool_calls", "usage": {} } },
    { "role": "tool", "tool_call_id": "replay_2_0", "content": "{ \"returncode\": 0, \"output\": \"COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\\n\", \"changed\": [] }", "extra": { "changed": [], "duration_ms": 123, "raw_output": "COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n", "returncode": 0 } },
    { "role": "exit", "content": "", "extra": { "exit_status": "Submitted", "submission": "" } }
  ],
  "trajectory_format": "mini-swe-agent-1.1"
}
```

`messages` is always what the model was sent on the last call. Each entry in `info.compactions`
records one compaction: `kind` (`mask` or `summary`), `reason` (`threshold`, `overflow` or
`manual`), the step, the estimate before and after, the window, the masked positions, and for a
summary the summary text, its cost and every message it replaced, in full.

A message with images has an `images` list: `media_type`, `data` (base64), `width`, `height` and
`source`, the file path or `mcp:<server>.<tool>`. The data is kept so a resumed session can send the
same pictures. When the mask pass removes an output with images, they move to
`extra.masked_images`, where they are kept but no longer sent. With `images.keep = "turn"` no image is
written: the message holds the text `[picture, not kept]` for each one.
