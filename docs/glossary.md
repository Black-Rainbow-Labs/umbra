# Glossary

This page explains the words the Umbra documentation uses. Each entry is one or two plain
sentences. The terms are grouped by topic, and each group is in alphabetical order.

If a word on another page is not here and should be, add it.

| Group | What it covers |
|---|---|
| [The conversation](#the-conversation) | the loop, a turn, how a turn ends, sessions and what is saved |
| [Tools and commands](#tools-and-commands) | the tools the model calls, how commands run and are approved |
| [Long sessions](#long-sessions) | the context window, compaction and the prompt cache |
| [Models and providers](#models-and-providers) | providers, local servers, thinking and the APIs Umbra talks to |
| [Memory](#memory) | what Umbra remembers between sessions |
| [Hooks](#hooks) | commands that run at fixed points of a session |
| [The interface](#the-interface) | the parts of the screen, editors and terminals |
| [Your own files](#your-own-files) | the files Umbra reads from you and from other tools |

## The conversation

| Term | What it means |
|---|---|
| **Action** | One command the model asks Umbra to run, or one MCP tool call. |
| **Comment prompt** | The prompt Umbra shows after Ctrl+C. What you type goes to the model as a comment, and the run carries on. See [Ctrl+C and steering](interrupting.md). |
| **Exit status** | How a turn or a run ended: `Replied`, `Submitted`, `Interrupted`, `LimitsExceeded`, `TimeExceeded`, `RepeatedFormatError`, `ModelError`, `UserQuit`, `HookBlocked` or `HookEnded`. [How it works](how-it-works.md) says why each one happens and gives its exit code. |
| **Finish check** | One message Umbra sends when the model replies right after changing files, asking it to run the check that proves the change. The `finish_check` setting turns it on. See [How it works](how-it-works.md). |
| **Finish style** | How a turn ends. With `finish = "reply"`, the default, a reply with no command ends the turn. With `finish = "submit"`, every reply must run a command until one prints `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT`. |
| **Fork** | Continuing a copy of a session and leaving the original as it was. `--fork` does it. |
| **Format error** | A reply Umbra cannot use, such as text mode with two fenced blocks. Umbra sends it back with what was wrong. Three in a row end the run with `RepeatedFormatError`. |
| **Model call** | One request to the model. The step limit counts model calls. |
| **Observation** | What the model is shown after an action: the output, the return code, and a note when the command timed out or was interrupted. |
| **Print mode** | The mode of Claude Code that runs one task without a screen, started with `claude -p`. Umbra's nearest option is `umbra -q -t "<task>" --exit-immediately`. |
| **Reply style** | The default finish style, `finish = "reply"`. The model ends a turn by replying with no command, and your next message continues the conversation. |
| **Requirement check** | One message Umbra sends before a turn ends, asking the model to check the requirements of your request with commands. The `requirement_check` setting chooses the message. See [How it works](how-it-works.md). |
| **Session** | One conversation with Umbra, saved after every step, with an id that is its start time in milliseconds. `umbra sessions` lists them. |
| **Session journal** | The file Umbra saves a session in: one line appended per step, with parts that repeat other parts left out and rebuilt when it is read. |
| **Step** | One model call and the actions it asked for. |
| **Sub agent** | A second conversation the model starts with the `task` tool to do one sub task. Only its report and the facts Umbra checks come back to the main conversation. Off by default. See [Sub agents](sub-agents.md). |
| **Steering** | Typing a message while the agent works. The message reaches the model before its next call. See [Ctrl+C and steering](interrupting.md). |
| **Submit style** | The finish style `finish = "submit"`, which keeps mini-swe-agent's behavior. Every reply must run a command, and a command that prints `COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT` as its first line and exits with code 0 ends the run. |
| **System prompt** | The first message of every session. It holds Umbra's instructions to the model, your instruction files and the list of your skills. `umbra prompt "<task>"` prints it. |
| **Token** | The unit a model reads and writes text in. About four characters of English. |
| **Trajectory** | The JSON file of one session, in mini-swe-agent's format. Its `messages` are exactly what the model was sent on the last call. Written with `-o` or `umbra export`. |
| **Turn** | Everything from one message you send to the reply that ends it. A session is one or more turns. |
| **Unattended run** | A run where nobody can answer a question: stdin is not a terminal and the run is not an editor session over ACP. With the anthropic provider, the model then chooses the most reasonable reading of an unclear request instead of asking. |

## Tools and commands

| Term | What it means |
|---|---|
| **Action format** | How the model asks for an action. In tool mode, the default, it makes a native tool call to `bash`. In text mode (`--text`) it writes one fenced `umbra_bash` block. |
| **Change summary** | The `changed` field of a command's result, which lists the files the command changed in the working directory. The `environment.change_summary` setting controls it. |
| **Confirm mode** | The default mode. Umbra shows each action and waits for Enter before it runs it. |
| **Deferred tools** | MCP tools sent to the model by name only, with a tool search tool that loads their definitions. Umbra does this when the definitions would take more than `mcp.defer_ratio` of the context window, which is 0.1 by default. |
| **Docker environment** | With `--docker <image>`, every command runs in a new container from that image instead of on your machine. See [Where commands run](environment.md). |
| **Edit tool** | The `edit` tool, which replaces one exact piece of text in an existing file and keeps its line endings and encoding. The `edit_tool` setting turns it on, and it is on by default. |
| **Human mode** | A mode in which you type the commands and the model sees them. `/c` or `/y` gives control back to the model. |
| **Image input** | A picture sent to the model, from `-i`, a path typed in a message, or an MCP tool result. See [Images](images.md). |
| **MCP** | The [Model Context Protocol](https://modelcontextprotocol.io). A program, the MCP server, offers tools, and Umbra offers them to the model next to `bash`. |
| **MCP transport** | How Umbra reaches an MCP server: stdio for a program it starts, Streamable HTTP or the older HTTP and SSE for a URL. |
| **Mode** | `confirm`, `yolo`, `human` or `refuse`. `/mode` and `umbra session mode` switch it during a session. |
| **Output limit** | The most characters of one command's output the model sees. A longer output is cut to its first half and its last half. The `environment.output_limit_chars` setting sets it. |
| **Output spill** | Saving a command output of more than 10,000 characters to a file and telling the model where it is. The `output_spill` setting turns it on, and it is off by default. |
| **Persistent shell** | The behavior where each command starts in the folder and with the exported variables the previous command ended with, as if one shell lasted the whole session. The `environment.persistent_shell` setting controls it. |
| **Refuse mode** | A mode that refuses every command without asking, so it needs no terminal. See [Modes](modes.md). |
| **Tool** | A named function the model can call, such as `bash`, `edit` or an MCP tool, with a description and a list of arguments. |
| **Tool search** | The `tool_search` tool. The model calls it to load the definitions of deferred MCP tools by name or by keyword. |
| **Whitelist** | The `whitelist_actions` setting, a list of regular expressions matched at the start of a command. In confirm mode, a command that matches runs without asking. |
| **Workspace guard** | The check that refuses a command whose text names a path outside the working directory. The `environment.workspace_guard` setting has the values `block`, `ask` and `off`, and is `off` by default. See [Where commands run](environment.md). |
| **Yolo mode** | A mode in which actions run without asking. `-y` starts in it and `/y` switches to it. |

## Long sessions

| Term | What it means |
|---|---|
| **Cache breakpoint** | A mark Umbra puts in a request to the anthropic provider. It tells the provider to keep everything before the mark in its prompt cache. A request has at most four. |
| **Compaction** | Making the history smaller when it nears the model's context window. Umbra first replaces old command outputs with a short placeholder (the mask pass), and when that is not enough asks the model to summarize the middle of the session (the summary pass). See [Long sessions and compaction](compaction.md). |
| **Context window** | The most tokens a model can read in one request. Umbra takes it from a setting, from the server, or from a built in table. |
| **Control folder** | `~/.umbra/control/<session id>/`, which a running terminal session keeps so that `umbra session` can change its model, mode or MCP servers. |
| **Kept first part** | The first part of the history that a mask pass never changes and a summary keeps word for word. `compaction.keep_first_ratio` sets its size, so the provider can read it from the prompt cache. |
| **Mask pass** | The first step of compaction. It replaces the content of old command outputs with a placeholder that gives the size and the return code. It makes no model call. |
| **Placeholder** | The text that replaces a masked output: `[Output removed to save context after you read it: ...]`. |
| **Prompt cache** | A provider's store of a request it has already read, so the next request with the same start costs less and answers sooner. Umbra keeps earlier messages unchanged so the cache keeps matching. |
| **Summary pass** | The second step of compaction. The model writes a summary of the middle of the session, and Umbra replaces that part of the history with it. |
| **Trigger** | The size at which compaction starts: `compaction.trigger_ratio` of the context window, 0.8 by default. |

## Models and providers

| Term | What it means |
|---|---|
| **Anthropic Messages API** | The API Umbra uses for Claude, `POST /v1/messages`. |
| **Bearer token** | A key sent in an `Authorization: Bearer` header. The `anthropic` provider sends one when you set `ANTHROPIC_AUTH_TOKEN` or use a Claude Code login. |
| **Cost** | The dollar price of a session, worked out from the token counts in each reply and a price table. A model with no price costs 0. See [Cost and usage](cost.md). |
| **Effort** | How much the model thinks before it answers, from `none` to `max`. `--effort`, `/effort` and the `effort` setting choose it. See [Thinking effort](effort.md). |
| **Keychain** | The macOS store for passwords. Claude Code keeps its login there, and Umbra reads it through `/usr/bin/security`. |
| **llama.cpp** | A program that runs a model on your machine and answers the OpenAI chat API. Its server is `llama-server`, and the `local` provider talks to it. |
| **Local server** | A model server on this machine, such as llama.cpp, Ollama or NInfer, which needs no key. |
| **Named model** | An entry `[models.<name>]` in the config with a `provider`, a `model` and an optional `label`. `-m` accepts the name, and the model pickers list it. |
| **NInfer** | A local model server that answers the OpenAI chat API, like llama.cpp. Umbra reads its context window at `/props` and sends its reasoning budget in the `thinking_budget` field. |
| **OAuth login** | The sign in that Claude Code saves in `~/.claude/.credentials.json` or in the macOS Keychain. Umbra uses its token for Claude when no API key is set. |
| **OpenAI chat API** | `POST /chat/completions`, which llama.cpp, Ollama, vLLM, LM Studio, OpenAI and OpenRouter all accept. Umbra calls these the `openai` kind. |
| **Provider** | A named way to reach a model, such as `anthropic`, `local` or `openrouter`. `-m provider/model` picks one. |
| **Provider kind** | How Umbra talks to a provider: `anthropic` for the Anthropic Messages API, `openai` for the OpenAI chat API, or `replay` for scripted replies. The kind decides some defaults. |
| **Reasoning** | The text a model writes to work out an answer before its reply. It is also called thinking, and it is counted as reasoning tokens. |
| **Reasoning budget** | The `reasoning_budget` setting of a provider. It asks an OpenAI compatible server to end the thinking of one reply after that many tokens. See [Local models](local-models.md). |
| **Replay provider** | A provider that answers from a JSON file of scripted replies. The tests and demos use it. |
| **Reply limit** | The `reply_limit` setting of a provider. It is the most tokens an ordinary reply may use on an OpenAI compatible server, below `max_tokens`. See [Local models](local-models.md). |
| **Weekly usage** | The share of your weekly Claude limit that is used, shown in the status bar for a Claude login. See [Cost and usage](cost.md#weekly-usage). |

## Memory

See [Memory](memory.md) for each term in use.

| Term | What it means |
|---|---|
| **Memory** | Umbra's store of earlier sessions. Before each of your messages reaches the model, Umbra adds the parts of earlier sessions that match it. |
| **Memory block** | The marked text Umbra appends to your message with what the memory search found. |
| **Note** | A short dated sentence in memory: a rule, a preference, a fact or a decision. |
| **Pinned notes** | The rules and preferences memory shows at the start of every session, whatever the message says. |
| **Store** | The one file, `~/.umbra/memory/memory.rdb`, that holds the text of earlier sessions and the notes. |
| **Window (memory)** | One stored piece of a session in memory: a message of yours, a reply with its commands, or the start and end of a command's output. It is a different thing from the context window, which is a limit on one request to the model. |

## Hooks

See [Hooks](hooks.md) for each term in use.

| Term | What it means |
|---|---|
| **Approval** | Your recorded yes to the hooks of one project. It is the SHA-256 of the project's hook definitions, kept in `~/.umbra/trusted-hooks.json`. A changed definition needs a new approval. |
| **Event** | One of the nine points of a session where hooks run, such as `pre_tool_use`, `stop` or `session_end`. |
| **Hook** | A command you configure in a `[[hooks.<event>]]` table. Umbra runs it at an event, sends it one JSON object on stdin, and reads its exit code and stdout as the answer. |
| **Hook answer** | What a hook returns: an exit code, and optionally one JSON object on stdout. It can allow, deny or block, add text for the model, or replace a tool input or output. |
| **Persistent hook** | A hook with `persistent = true`. Umbra starts one process the first time it matches and keeps it for the session, writing one JSON line per event to its stdin and reading one JSON line from its stdout. |
| **Project hook** | A hook in the project's `.umbra/config.toml`. It runs only after you approve the project's hooks. |
| **Stop hook** | A hook on the `stop` event. It can keep a turn open by returning feedback, up to `hooks.max_stop_blocks` times in a row. |

## The interface

| Term | What it means |
|---|---|
| **ACP** | The [Agent Client Protocol](https://agentclientprotocol.com). An editor starts `umbra acp` and talks to it in JSON-RPC on stdin and stdout. |
| **Command group** | Consecutive shell commands shown as one collapsed row, `Ran 3 shell commands · 0:42`. A click opens it. |
| **Configuration modal** | The settings editor `/config` opens, with sections on the left and fields on the right. |
| **conhost** | The classic Windows console window. Umbra turns the mouse off there by default, so a drag uses the console's own selection. |
| **Fullscreen view** | Umbra's screen in a terminal. It uses the alternate screen, the way `vim` does, so your shell comes back as it was when Umbra exits. |
| **Header** | The first block of the transcript: the logo, the version, and the model, folder, mode, skills and MCP rows. |
| **Inline view** | Printing below the shell prompt with no fullscreen view. `--no-fullscreen` asks for it, and a pipe always gets it. |
| **Input line** | The line at the bottom where you type. It is there while the agent works, so a message can be sent at any time. |
| **Mermaid diagram** | A diagram written as text in a code block marked `mermaid`. Umbra draws it with box characters. See [How replies are drawn](rendering.md). |
| **OSC 52** | A terminal escape sequence that asks the terminal to copy text to the clipboard. Umbra uses it when you select text with the mouse. |
| **Picker** | A list above the input line to choose from: models, modes, sessions or skills. |
| **Status bar** | The last row of the fullscreen view: the context bar, the agent time, the cost, the model, the weekly usage and any MCP error. |
| **Syntax colors** | The colors of fenced code blocks and shell commands. The `syntax_highlight` setting turns them on. See [How replies are drawn](rendering.md#syntax-colors). |
| **Transcript** | The scrolling record of the session: your prompts, the replies, the command groups and the notices. |

## Your own files

| Term | What it means |
|---|---|
| **`@path` import** | A line in a Claude Code or Gemini instruction file that pulls another file into it. Umbra follows imports up to four levels deep. |
| **Command file** | A Markdown or TOML file that holds a prompt. Its name becomes a slash command. See [Slash commands](slash-commands.md). |
| **Git Bash** | The bash program that comes with Git for Windows. On Windows, Umbra runs commands with it. Umbra never uses `C:\Windows\System32\bash.exe`, which would run commands inside WSL. |
| **Homebrew** | A package manager for macOS and Linux. `brew install black-rainbow-labs/umbra/umbra` installs Umbra. |
| **Instruction file** | A Markdown file that tells an agent how to work, such as `~/.claude/CLAUDE.md`, a project's `AGENTS.md`, or a Cursor rule. Umbra adds them to the system prompt, the most general first. |
| **Jinja template** | A text with `{{ variable }}` placeholders and simple logic. Umbra's system prompt, task message, error messages and compaction prompts are Jinja templates, and the `templates` settings replace them. See [Prompt templates](templates.md). |
| **Project root** | The nearest folder at or above the working folder that holds `.git`. With no `.git`, the working folder itself. |
| **Skill** | A folder with a `SKILL.md` file whose frontmatter gives a name and a description. Umbra lists each skill's name, description and path in the system prompt, and the model reads the file when a task matches. See [Skills](skills.md). |
| **Slash command** | A task that starts with `/name`. Umbra replaces it with that command's prompt from a file such as `.claude/commands/name.md`, or with a skill of that name. [Slash commands](slash-commands.md) lists the commands Umbra has built in. |
| **Source** | One other tool whose files Umbra reads, such as `claude` or `codex`. `--no-source <name>` ignores one. |
| **Spool file** | A file in `~/.umbra/telemetry/` that holds usage statistics that could not be sent yet. The next start sends them. See [Usage statistics and privacy](privacy.md). |
| **Telemetry** | The anonymous usage statistics Umbra sends: which commands and tools are used and how often they fail. They never hold a prompt, code or a path. `telemetry.enabled = false` turns them off. See [Usage statistics and privacy](privacy.md). |
| **WSL** | The Windows Subsystem for Linux, a way to run Linux programs on Windows. `C:\Windows\System32\bash.exe` starts it, and Umbra does not use that program. |
