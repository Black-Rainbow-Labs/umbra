# Getting started

This page installs Umbra, chooses a model, runs a first task, and shows how to check what Umbra found on your machine. It takes about five minutes. When something does not work, [Common questions and troubleshooting](troubleshooting.md) has the messages Umbra prints and what to do about each one.

The output on this page was printed by Umbra 1.3.0 on Windows. It used a fake home folder, a small project called `shop`, and a scripted model, so no real model was called. Paths are shown as `/home/you/...`.

## Terms used on this page

| Term | Meaning |
|---|---|
| Provider | The service that runs a model, such as Anthropic, OpenAI, OpenRouter, or a model server on your own machine. A model is named `provider/model`, for example `anthropic/claude-haiku-5-5`. |
| Confirm mode | Umbra shows each command and waits for you before it runs. |
| Yolo mode | Umbra runs every command without asking. |
| Fullscreen view | Umbra's screen on the terminal's alternate screen, the way `vim` and `less` draw. |
| Instruction file | A Markdown file such as `CLAUDE.md` or `AGENTS.md` that tells a coding agent how to work in a project. |
| Skill | A folder with a `SKILL.md` file of instructions that the model reads when a task matches it. |
| MCP server | A program that gives the model extra tools. MCP is the Model Context Protocol. |

[The glossary](glossary.md) explains every other term.

## Supported platforms

| Platform | Release archive |
|---|---|
| macOS on Apple silicon | `umbra-aarch64-apple-darwin.tar.gz` |
| macOS on Intel | `umbra-x86_64-apple-darwin.tar.gz` |
| Linux on x86_64 | `umbra-x86_64-unknown-linux-musl.tar.gz` |
| Linux on arm64 | `umbra-aarch64-unknown-linux-musl.tar.gz` |
| Windows on x86_64 | `umbra-x86_64-pc-windows-msvc.zip` |
| Windows on arm64 | `umbra-aarch64-pc-windows-msvc.zip` |

The Linux builds are static, so they run on any distribution. On any other machine the install script stops with `no Umbra build for <system>`, and `umbra update` stops with `there is no Umbra release for <system> on <processor>`. You can build Umbra from source on those machines. See [Repository and building](repository.md).

## Install

**macOS and Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.sh | sh
```

**Windows**, in PowerShell or Command Prompt

```bat
powershell -ExecutionPolicy ByPass -c "irm https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.ps1 | iex"
```

Both scripts download the archive for your machine from the [latest GitHub release](https://github.com/Black-Rainbow-Labs/umbra/releases/latest), check it against the release's `SHA256SUMS`, and install it into your home folder. Neither needs administrator rights.

| Script | Needs | Installs into | Variables it reads |
|---|---|---|---|
| `install.sh` | `curl` or `wget`, and `tar` | `~/.local/bin` | `UMBRA_VERSION` installs one version instead of the newest. `UMBRA_INSTALL_DIR` installs into another folder. |
| `install.ps1` | PowerShell | `%LOCALAPPDATA%\Programs\umbra`, which the script adds to your user `PATH` | The same two. |

To install one version, set the variable in the same command. On macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.sh | UMBRA_VERSION=1.3.0 sh
```

In PowerShell:

```powershell
$env:UMBRA_VERSION = '1.3.0'; irm https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.ps1 | iex
```

When the install folder is not on your `PATH`, `install.sh` prints the line to add to your shell profile. `install.ps1` adds the folder for you and says `Open a new terminal to use it.`

**Windows needs Git for Windows.** Umbra runs commands with Git Bash, so install [Git for Windows](https://gitforwindows.org). Umbra never uses `C:\Windows\System32\bash.exe`, which would run the command inside WSL. Without Git Bash Umbra falls back to `cmd /C`, and the commands the model writes for bash fail. [Common questions and troubleshooting](troubleshooting.md#git-bash-is-missing-on-windows) explains how to fix that. When `install.ps1` finds no Git Bash it prints `Umbra runs commands with Git Bash. Install Git for Windows: https://gitforwindows.org`.

**Other ways to install**

| How | Command |
|---|---|
| Homebrew, macOS and Linux | `brew install black-rainbow-labs/umbra/umbra` |
| cargo, from source | `cargo install --git https://github.com/Black-Rainbow-Labs/umbra --locked` |
| A download | The `.tar.gz` or `.zip` for your machine from the [releases page](https://github.com/Black-Rainbow-Labs/umbra/releases/latest) |
| From a checkout | `cargo install --path .`, with Rust 1.85 or newer |
| An editor | Pick Umbra from the editor's ACP agent list. See [Editors and ACP](acp.md) |

Check that Umbra is on your `PATH`:

```text
$ umbra --version
umbra 1.3.0
```

**To have another coding agent install Umbra for you**, paste this to it:

```text
Install Umbra, the coding agent from https://github.com/Black-Rainbow-Labs/umbra.
On macOS or Linux run: curl -fsSL https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.sh | sh
On Windows run in PowerShell: irm https://raw.githubusercontent.com/Black-Rainbow-Labs/umbra/main/install.ps1 | iex
On Windows, check that Git for Windows is installed, because Umbra runs commands with Git Bash.
Then run `umbra --version` to check it is on the PATH, and run
`umbra setup --model anthropic/claude-haiku-5-5 --no-test` (or another provider/model I name) to save the model.
To add it to an editor that speaks ACP, the command is `umbra` with the argument `acp`.
```

## Choose a model

`umbra setup` asks which provider and model to use, sends one short request to check that the model answers, and then saves the answer as `model` in `~/.umbra/config.toml`. Every other key in that file stays as it was.

```text
$ umbra setup
Which model should Umbra use?
  1. Anthropic Claude (an API key, or your Claude Code login)
  2. A local llama.cpp server on http://localhost:8080
  3. Ollama on http://localhost:11434
  4. OpenAI (an API key)
  5. OpenRouter (an API key)
Number [1]: 4
Model name [gpt-5]:
```

The number in brackets is the answer Umbra uses when you press Enter. The model name has a default for each provider:

| Number | Provider | Default model name |
|---|---|---|
| 1 | Anthropic Claude | `claude-sonnet-5-5` |
| 2 | A local llama.cpp server | `local-model` |
| 3 | Ollama | `llama3.3` |
| 4 | OpenAI | `gpt-5` |
| 5 | OpenRouter | `anthropic/claude-sonnet-5-5` |

| Option | What it does |
|---|---|
| `--model provider/model` | Saves this model without asking, such as `umbra setup --model local/qwen`. |
| `--no-test` | Saves the model without sending the test request. |
| `--check-only` | Sends the test request to the model named with `--model` and saves nothing. It needs `--model` and cannot be combined with `--no-test`. |

### The key

Umbra needs a credential for Anthropic, OpenAI and OpenRouter. It looks in this order:

1. A key saved as `api_key` in the provider's table in `~/.umbra/config.toml`.
2. The environment variable: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `OPENROUTER_API_KEY`.
3. For Claude only, `ANTHROPIC_AUTH_TOKEN`, then the login that Claude Code saved. When you are signed in to Claude Code, you need no key. `umbra setup` prints `Found your Claude Code login; Umbra will use it. Set ANTHROPIC_API_KEY to use an API key instead.`

When the environment variable is not set and there is no Claude Code login, `umbra setup` asks for the key. Pasting a key saves it as plain text in `~/.umbra/config.toml`, in the table of the provider you chose. This is the file after choosing OpenAI and pasting a key:

```toml
model = "openai/gpt-5"

[providers.openai]
api_key = "sk-example-1234"
```

Anyone who can read that file can read the key, so an environment variable set in your shell profile is the safer place. Press Enter at the key prompt to skip it. `umbra setup --model provider/model` never asks for a key. A local llama.cpp or Ollama server needs no key. [Models](providers.md) covers every provider.

### The test

Before it saves, `umbra setup` checks the credential, whether the server answers, and whether the model completes a short request. A model that fails the test is not saved, so the default model stays as it was. This is the result for a local server that is not running:

```text
$ umbra setup --model local/qwen
Testing local/qwen...
  [ok]     credentials: no key needed for a local server
  [failed] reachability: could not connect: io: No connection could be made because the target machine actively refused it. (os error 10061)
  [failed] completion: could not connect: the stream from http://localhost:8099/v1/chat/completions broke: io: No connection could be made because the target machine actively refused it. (os error 10061)
Not saved: local/qwen did not pass the test, so the default model is unchanged. Pass --no-test to save it without the test.
```

`umbra setup` exits with 1 when the test fails or the credential is missing. The wording after `could not connect` depends on your operating system.

You can skip `umbra setup` and pass the model on every run with `-m provider/model`, or set the `UMBRA_MODEL` environment variable.

## Run a first task

Run this in a project folder:

```bash
umbra -m anthropic/claude-haiku-5-5 "create sum.py that prints the sum of 1 to 100, run it, and tell me the result"
```

Umbra opens the fullscreen view, sends the task to the model, and shows each command the model asks for. This is the screen when the model asks for its first command. The header above these lines is left out, and so are the empty rows.

```text
  Ctrl+C interrupts · / lists commands · Tab moves through the transcript · drag to copy

❯ create sum.py that prints the sum of 1 to 100, run it, and tell me the result

● I will write sum.py and run it.

  $ echo 'print(sum(range(1, 101)))' > sum.py && python sum.py
Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not:
 context ▍░░░░░░░░░░░░░░░░░░┊░░░░   1% · 1.8k / 128k │ 0:00 │ claude-haiku-5-5
```

The line that starts with `Run?` lists what you can do:

| You press or type | What happens |
|---|---|
| Enter | The command runs in the session's shell, and the model gets the output. |
| A reason, then Enter | The command does not run. The model gets your reason. |
| `/y` | Umbra switches to yolo mode, so later commands run without asking. |
| `/u` | Umbra switches to human mode, where you type the commands. |
| `/h` | Umbra lists the commands you can type here. |

After you press Enter, the command runs and the model sends its answer. The three lines of the command are collapsed into one row, and the model's reply ends the turn:

```text
❯ create sum.py that prints the sum of 1 to 100, run it, and tell me the result

● I will write sum.py and run it.

 ▸ ✔ Ran 1 shell command · 0:00

● sum.py prints 5050, the sum of the numbers from 1 to 100.

❯
 context ▍░░░░░░░░░░░░░░░░░░┊░░░░   1% · 1.8k / 128k │ 0:00 │ claude-haiku-5-5
```

When the model replies without asking for a command, the turn ends and the input line waits for your next message. Type it to continue the same conversation. Press Enter on the empty input line, press Ctrl+D, or type `/quit` to end the session. Your shell comes back as it was, with the path of the session's journal printed under it:

```text
  session /home/you/.umbra/trajectories/1796594478994.traj.journal.jsonl
```

The journal is the saved session. `umbra resume` continues it later. When the run also wrote a trajectory file, because you passed `-o <file>` or set `output`, the line starts with `trajectory` and names that file instead. See [Sessions](sessions.md).

In the inline view, which Umbra uses when its output goes to a pipe or when you pass `--no-fullscreen`, the same run prints below your shell prompt and ends with the hint `Type a follow up task, or press Enter to quit`:

```text
❯ create sum.py that prints the sum of 1 to 100, run it, and tell me the result

● I will write sum.py and run it.
  $ echo 'print(sum(range(1, 101)))' > sum.py && python sum.py
Run? [Enter] yes, /y yolo, /u human mode, /h help, or type why not:   ⎿  5050

● sum.py prints 5050, the sum of the numbers from 1 to 100.

  Type a follow up task, or press Enter to quit
❯   session /home/you/.umbra/trajectories/1796594046883.traj.journal.jsonl
```

The same task on a local model served by llama.cpp's `llama-server` on port 8080:

```bash
umbra -m local/qwen "create sum.py that prints the sum of 1 to 100, run it, and tell me the result"
```

Add `-y` to run every command without asking. Use it in a container (`--docker <image>`) or in a checkout you can throw away. [Modes](modes.md) explains the four modes, which are confirm, yolo, human and refuse.

The first time Umbra runs, it prints one line about anonymous usage statistics and how to turn them off. [Usage statistics and privacy](privacy.md) lists every value.

## See what Umbra found

Umbra reads the files you already set up for other coding agents. These commands list what it found before you run anything. The listings come from the `shop` project: a `CLAUDE.md` in the home folder, a Cursor rule and an `AGENTS.md` in the project, two skills from two tools, a slash command, and one MCP server.

```text
$ umbra instructions
3 instruction files, 263 bytes

claude     User      121 bytes  /home/you/.claude/CLAUDE.md
cursor     Project       46 bytes  /home/you/shop/.cursor/rules/money.mdc
agents     Project       96 bytes  /home/you/shop/AGENTS.md
```

The files are listed in the order the model reads them, the most general first, so a project's file comes after your own and wins when they disagree.

```text
$ umbra skills
2 skills

sql-style                    agents         User
    How SQL is written in my projects. Use when writing or changing a SQL query or migration.
    /home/you/.agents/skills/sql-style/SKILL.md
release-notes                claude         User
    Write release notes for the changes since the last tag. Use when asked for release notes or a changelog entry.
    /home/you/.claude/skills/release-notes/SKILL.md
```

```text
$ umbra commands
1 commands

/review                      claude     /home/you/shop/.claude/commands/review.md
```

```text
$ umbra mcp
1 MCP servers (first one found wins for each name). `umbra mcp enable <name>` and `umbra mcp disable <name>` change which start.

files                on   claude          Project /home/you/shop/.mcp.json
    stdio: npx -y @modelcontextprotocol/server-filesystem . (0 env vars)
```

`umbra mcp --connect` starts the servers and lists their tools. This is the start of its output for the same server:

```text
$ umbra mcp --connect
files                connected, protocol 2025-11-25, 16 tools

mcp__files__read_file                              Read the complete contents of a file as text. DEPRECATED: Use read_text_file instead.
mcp__files__read_text_file                         Read the complete contents of a file from the file system as text. Handles various text en...
```

| Command | What it lists |
|---|---|
| `umbra instructions` | The instruction files, in prompt order, with their sizes |
| `umbra skills` | Every skill, the tool whose folder it came from, and its path |
| `umbra commands` | The slash commands |
| `umbra mcp` | The MCP servers, `on` or `off`, and the file each came from. `--connect` starts them and lists their tools |
| `umbra prompt "<task>"` | The exact system prompt and first message a task would get. `--connect` starts the MCP servers so their tools appear in it |

Every listing command takes `--json`. [Where files are found](discovery.md) lists every place Umbra looks, and [Files Umbra keeps](files.md) lists the files Umbra writes.

## Keep it up to date

In the fullscreen view Umbra checks for a newer release once a day. When there is one, a prompt above the input line offers **Install and restart**, **Remind me tomorrow** and **Skip this version**. You can also run the update yourself:

```text
$ umbra update --check
umbra 1.3.0 is the newest release
```

`umbra update` installs the newest release, and `/update` does the same inside a session and restarts into the same session. A Homebrew install is updated with `brew upgrade`, which `umbra update` runs for you. [Command line](command-line.md) describes the update options, the checksum check and the files an update leaves.

## Where to go next

- Add a model, a key or a local server: [Models](providers.md) and [Local models](local-models.md).
- Stop Umbra asking before every command, or refuse every command: [Modes](modes.md).
- Learn the screen, the keys and the commands that start with `/`: [The terminal view](terminal.md) and [Slash commands](slash-commands.md).
- Stop a run, steer it, or pick a session up later: [Ctrl+C and steering](interrupting.md) and [Sessions](sessions.md).
- Write instructions, a skill or a slash command for your project: [Where files are found](discovery.md) and [Skills](skills.md).
- Add tools from an MCP server: [MCP](mcp.md).
- Change a setting: [Configuration](configuration.md) and [Command line](command-line.md).
- See what a task costs: [Cost and usage](cost.md).
- Understand what the model sees at each step: [How it works](how-it-works.md).
- Use Umbra in Zed, a JetBrains IDE or Unluminous: [Editors and ACP](acp.md).
- Fix a problem: [Common questions and troubleshooting](troubleshooting.md).
