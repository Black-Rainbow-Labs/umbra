# Umbra

Umbra is a coding agent for the terminal, written in Rust. You give it a task, it asks a model what
to do, runs the commands the model asks for, shows the model what happened, and repeats until the
model replies without a command. Your next message continues the same conversation.

It works with any model: Claude, OpenAI, OpenRouter, or a local model on llama.cpp, Ollama or vLLM.
It reads the instruction files, skills, slash commands and MCP servers you already set up for Claude
Code, Codex, Gemini CLI, opencode, Cursor, Copilot, Windsurf and Cline, so it knows your project on
the first run. It shows every command before it runs, lets you steer it while it works, and saves
every session so it can be picked up later, in the terminal or in an editor that speaks the
[Agent Client Protocol](https://agentclientprotocol.com). [The glossary](docs/glossary.md) explains
every term this page uses.

```text
$ umbra -m anthropic/claude-haiku-5-5 "two tests fail. find out why and fix it"
```

**Documentation:** [umbra.ing/docs](https://umbra.ing/docs) has every chapter with pictures and
clips of the real program. The reference pages are in [docs/](docs/README.md).

## Install

**macOS and Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.sh | sh
```

**Windows**, in PowerShell or Command Prompt

```bat
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.ps1 | iex"
```

Neither command needs administrator rights. On Windows, install [Git for Windows](https://gitforwindows.org)
too, because Umbra runs commands with Git Bash. [Getting started](docs/getting-started.md) lists the
supported platforms, installing one version, Homebrew and cargo, and having a coding agent install
Umbra for you.

## Your first task

```bash
umbra setup                                    # choose a provider and model, saved in ~/.umbra/config.toml
umbra "create sum.py that prints the sum of 1 to 100, run it, and tell me the result"
```

If you are signed in to Claude Code, Umbra uses that login for Claude. Otherwise set
`ANTHROPIC_API_KEY`, or the key of the provider you chose. A local llama.cpp or Ollama server needs
no key.

Umbra shows each command before it runs and waits. Press Enter to run it, type a reason to refuse
it, or type `/y` to run the rest without asking. `umbra -y` starts in that mode. When the model
replies without a command, the turn ends, and you type your next message or press Enter on the
empty line to end the session. [Getting started](docs/getting-started.md) shows what the screen
looks like at each step and lists what Umbra found on your machine before you run anything.

## What it does

Every row links the page that explains the feature. [The documentation index](docs/README.md) lists
every page.

| Feature | What it gives you | Page |
|---|---|---|
| The loop and its two tools | The model has `bash` and `edit`, an exact text replacement in an existing file. The folder and exported variables carry over from one command to the next. | [How it works](docs/how-it-works.md) |
| Your setup | `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, Cursor, Copilot, Windsurf and Cline rules, skills, slash commands and MCP servers from the tools you already use. | [Where files are found](docs/discovery.md) |
| Skills and slash commands | Write a folder of instructions the model reads when a task matches, or a Markdown file that becomes a `/` command. | [Skills](docs/skills.md), [Slash commands](docs/slash-commands.md) |
| MCP | Add tools from any MCP server, and start, stop and check them from a panel. | [MCP](docs/mcp.md) |
| Confirm, yolo, human and refuse | See each command before it runs, run them all, type them yourself, or refuse them all. | [Modes](docs/modes.md) |
| Where commands run | The local shell, a persistent shell, or a Docker container with `--docker <image>`, and a guard that refuses a path outside the working folder. | [Where commands run](docs/environment.md) |
| The fullscreen view | A transcript with collapsed command groups, an input line that is always there, pickers, a configuration view and a status bar with the context use, agent time, cost and weekly usage. | [The terminal view](docs/terminal.md) |
| Replies drawn in the terminal | Markdown, footnotes, math, Mermaid diagrams and syntax colors. | [How replies are drawn](docs/rendering.md) |
| Ctrl+C and steering | Ctrl+C stops the command or model call and asks for a comment. A line typed while the agent works reaches it before its next call. | [Ctrl+C and steering](docs/interrupting.md) |
| Sessions | Saved after every step. `umbra resume` opens a picker, and `--fork` continues a copy. | [Sessions](docs/sessions.md) |
| Long sessions | Near 80% of the context window, Umbra replaces old command outputs with a short note, then summarizes the middle of the conversation. | [Long sessions and compaction](docs/compaction.md) |
| Memory between sessions | Notes and the text of earlier sessions, searched and added to a new session. | [Memory](docs/memory.md) |
| Hooks | Commands that run before and after tool calls and at the end of a turn, and can block a call. | [Hooks](docs/hooks.md) |
| Images | `-i shot.png`, an image path typed in a task, and images an MCP tool returns. | [Images](docs/images.md) |
| Models | Claude, OpenAI, OpenRouter and any server that speaks the OpenAI protocol. | [Models and credentials](docs/providers.md), [Local models](docs/local-models.md) |
| Thinking effort and cost | Set how much the model thinks, and see what a task costs. | [Thinking effort](docs/effort.md), [Cost and usage](docs/cost.md) |
| Editors | `umbra acp` runs in Zed, the JetBrains IDEs and Unluminous, with modes, a model picker, sessions shared with the terminal, and Stop. | [Editors and ACP](docs/acp.md) |
| Its own command line | `umbra setup`, `umbra config set`, `umbra models`, `umbra mcp disable`, `umbra memory`, `umbra hooks`, `umbra session model`, `umbra export` and `umbra update`. The agent can run them to change its own settings and session. | [Command line](docs/command-line.md), [Configuration](docs/configuration.md) |
| Files Umbra keeps | Every file in `~/.umbra` and in a project, and whether it is safe to delete. | [Files Umbra keeps](docs/files.md) |
| Problems | The messages Umbra prints and what to do about each. | [Common questions and troubleshooting](docs/troubleshooting.md) |

## What it leaves out

Subagents, plan mode, a todo list tool and web search are not in this version, to keep the loop as
small and easy to follow as mini-swe-agent's. An MCP server can supply several of them.
[Feature comparison](docs/feature-comparison.md) has the full table against mini-swe-agent, Claude
Code, Codex CLI and opencode.

## Usage statistics

Umbra sends anonymous usage statistics: the events `app_open`, `feature`, `feature_error`,
`app_crash` and `app_close`, which say which commands and tools are used and how often they fail.
They never hold a prompt, a reply, code, a file name, a path or an error message. The first run
prints one line about them. `telemetry.enabled = false` in `~/.umbra/config.toml`, the **Usage
statistics** toggle in `/config`, or `UMBRA_TELEMETRY=off` turns them off. They are never sent when
`CI` is set. [Usage statistics and privacy](docs/privacy.md) lists every event and value.

## Working on Umbra

```bash
cargo build
cargo test
```

[Repository and building](docs/repository.md) lists what is where and what each test checks, and
[`AGENTS.md`](AGENTS.md) has the rules for a change, including the documentation every change
updates. Umbra is MIT licensed.
