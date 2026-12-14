# Common questions and troubleshooting

This page has two parts. The first part answers the questions people ask most, in a few sentences each, with a link to the page that explains the feature. The second part lists the problems you can meet, with the exact message Umbra prints, the cause, and the fix.

The messages in the second part were printed by Umbra 1.3.0 on Windows with a fake home folder and a scripted model. A message that names an operating system error, such as `os error 10061`, reads differently on macOS and Linux. Paths are shown as `/home/you/...`.

## Common questions

### How do I add an API key?

Set the key in an environment variable in your shell profile: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `OPENROUTER_API_KEY`. Or save it in the configuration file with `umbra config set providers.openai.api_key <key>`, which stores it as plain text in `~/.umbra/config.toml`. `umbra setup` also asks for a key and saves it there. A key in the file wins over the environment variable. When you are signed in to Claude Code, Umbra uses that login for Claude and you need no key. See [Getting started](getting-started.md) and [Models](providers.md).

### How do I stop Umbra asking before every command?

Start with `umbra -y`, type `/y` at the `Run?` prompt, or run `umbra config set mode yolo` so every session starts in yolo mode. To skip the question for only some commands, list them in `whitelist_actions`, for example `whitelist_actions = ["ls", "git (status|diff|log)"]`. Use yolo mode in a container or a checkout you can throw away. See [Modes](modes.md).

### Where are my sessions kept?

In `~/.umbra/trajectories`, one journal for each session, with a small record for each in `~/.umbra/sessions`. `umbra sessions` lists the sessions of the current folder, newest first, and `umbra resume` continues one. See [Sessions](sessions.md) and [Files Umbra keeps](files.md).

### How do I write a skill?

Make a folder with a `SKILL.md` file that starts with a `name` and a `description`, and put it in `.umbra/skills`, `.claude/skills` or `.agents/skills` in your project, or in the same folders in your home folder. Run `umbra skills` to check that Umbra found it. See [Skills](skills.md).

### What does a task cost?

The status bar shows the cost of the session. Umbra works it out from the token counts in each reply and a price table, and a model with no price, such as a local model, costs 0. `-l <dollars>` or `--cost-limit <dollars>` ends a run when it reaches that cost. See [Cost and usage](cost.md).

### How do I change a setting?

Run `umbra config set <key> <value>`, open the `/config` view in a session, or edit `~/.umbra/config.toml`. A project's `.umbra/config.toml` overrides your file for that project, and `--project` makes `umbra config set` write it. `umbra config list` shows every setting and the file it came from. See [Configuration](configuration.md) and [Command line](command-line.md).

### How do I turn compaction off?

Pass `--no-compact` for one run, or run `umbra config set compaction.enabled false` for every run. Compaction is on by default and keeps a long session inside the model's context window. See [Long sessions and compaction](compaction.md).

### How do I set the thinking effort?

Type `/effort high` in a session, pass `--effort high`, or run `umbra config set effort high`. `/effort` with no level lists the levels the current model takes. See [Thinking effort](effort.md).

### How do I run commands in Docker?

Pass `--docker <image>`, or set `environment.kind = "docker"` and `environment.image` in the configuration. Every command then runs in a new container from that image. See [Where commands run](environment.md).

### How do I send an image?

Pass `-i shot.png` when you start Umbra, or type the path of an image file in a message. See [Images](images.md).

### How do I turn usage statistics off?

Run `umbra config set telemetry.enabled false`, switch **Usage statistics** off in `/config`, or set `UMBRA_TELEMETRY=off` for one run. Umbra never sends statistics when `CI` is set. See [Usage statistics and privacy](privacy.md).

### How do I update or uninstall Umbra?

Run `umbra update` to install the newest release, or `brew upgrade black-rainbow-labs/umbra/umbra` for a Homebrew install. Umbra has no uninstall command. Delete the `umbra` program from the folder it was installed in (`~/.local/bin` or `%LOCALAPPDATA%\Programs\umbra`), or run `brew uninstall umbra` or `cargo uninstall umbra`. Deleting `~/.umbra` removes your settings, sessions and memory. On Windows the installer added its folder to your user `PATH`, and that entry stays until you remove it. See [Getting started](getting-started.md) and [Files Umbra keeps](files.md).

## Problems

### The model server is not reachable

You see this on standard error, repeated while Umbra waits:

```text
umbra: model call failed (the stream from http://localhost:8099/v1/chat/completions broke: io: No connection could be made because the target machine actively refused it. (os error 10061)), retrying in 4.0s
```

After the last retry the run ends:

```text
✖ Stopped: model call failed: the stream from http://localhost:8099/v1/chat/completions broke: io: No connection could be made because the target machine actively refused it. (os error 10061)
```

Umbra exits with 1 and the session's exit status is `ModelError`.

**Cause.** Nothing answers at the provider's `base_url`. The model server is not running, it listens on another port, or `base_url` is wrong. Umbra retries a call that never reaches the server, and a call that fails with HTTP 408, 409, 429 or 5xx. The waits are 4, 8, 16, 32 and then 60 seconds, for up to 10 attempts, which is about six minutes. Ctrl+C during a wait stops the retries. An authentication error, a bad request or an unknown model fails at once without a retry.

**Fix.**

1. Start the model server, such as `llama-server` for the `local` provider.
2. Read the address Umbra uses with `umbra config get providers.local.base_url`. For the `local` provider the default is `http://localhost:8080/v1`, and for `ollama` it is `http://localhost:11434/v1`.
3. Test the model without starting a session with `umbra setup --check-only --model local/qwen`. It prints one line for the credential, one for reachability and one for a short completion.

See [Models](providers.md) for the retries and [Local models](local-models.md) for llama.cpp.

### No credential found

Umbra checks the credential before it sends anything, and exits with 2. The message depends on the provider:

```text
umbra: no Anthropic credential found. Set ANTHROPIC_API_KEY, or sign in to Claude Code (run claude) so its login is saved
umbra: no API key for provider 'openai': set OPENAI_API_KEY or api_key in ~/.umbra/config.toml
umbra: no API key for provider 'openrouter': set OPENROUTER_API_KEY or api_key in ~/.umbra/config.toml
```

A Claude login that has expired gives a different message:

```text
the Claude Code login in <source> has expired. Run claude once to refresh it, or set ANTHROPIC_API_KEY
```

**Cause.** The environment variable is not set in the shell that started Umbra, no key is saved in `~/.umbra/config.toml`, and for Claude there is no Claude Code login. A key you exported in one terminal window is not set in another.

**Fix.** Set the variable in your shell profile and open a new terminal, or run `umbra config set providers.<provider>.api_key <key>`. Run `claude` once to refresh an expired login. A provider whose `base_url` names a host other than `api.anthropic.com` never gets the Claude Code login, so it needs its own key or `auth = "claude_code"`. [Getting started](getting-started.md#the-key) lists the order Umbra looks in.

A missing model gives a similar message:

```text
umbra: no model set. Run `umbra setup` to choose one, pass -m provider/model, for example -m anthropic/claude-haiku-5-5 or -m local/qwen, or set model in ~/.umbra/config.toml
```

### The exit code and the stop message

`umbra` exits with a code that says how the run ended. In a terminal the run also ends with a line that starts with `✖ Stopped`, `■ Ended` or `▲ Interrupted`.

| Exit code | What you see | Cause and fix |
|---|---|---|
| 0 | No stop line | The model replied or submitted. The exit status is `Replied` or `Submitted`. Nothing to fix. |
| 1 | `✖ Stopped: the step or cost limit was reached` | The exit status is `LimitsExceeded`. You passed `--step-limit` or `-l`, or set `step_limit` or `cost_limit`. The default is no limit. In a terminal Umbra first asks `Limit reached (steps 1, cost $0.00). New limits as steps,cost (0 means none), or Enter to stop:`. Type `50,5` to carry on with new limits. |
| 1 | `✖ Stopped: the time limit was reached` | The exit status is `TimeExceeded`. The run took longer than `wall_time_limit_seconds`, which is 0 (no limit) by default. Raise the setting. |
| 1 | `✖ Stopped: the model replied without a usable command too many times in a row` | The exit status is `RepeatedFormatError`. The model replied three times in a row with no command in the format Umbra asked for. This happens with `--text` or `--finish submit` and a model that does not follow the format. Use a stronger model, or raise `max_consecutive_format_errors`. |
| 1 | `✖ Stopped: model call failed: ...` | The exit status is `ModelError`. See [The model server is not reachable](#the-model-server-is-not-reachable). |
| 1 | `■ Ended` | The exit status is `UserQuit`. You typed `/quit` while the agent was working, typed `/q` in human mode, or ran `umbra session quit`. The session ends after the current step. `/quit` at the follow up prompt ends the session with exit code 0. |
| 1 | `✖ Stopped: HookBlocked` | A `user_prompt_submit` hook refused your message. Read the reason the hook printed. See [Hooks](hooks.md). |
| 2 | A line that starts with `umbra:` | Umbra could not start the run. See the list below. |
| 130 | `▲ Interrupted` | You pressed Ctrl+C and then ended the run, for example with `/q` at the comment prompt, or Ctrl+C pressed where nobody can be asked. See [Ctrl+C and steering](interrupting.md). |

A run that Umbra could not start prints one line that starts with `umbra:`, and exits with 2. These are the lines:

```text
umbra: no model set. Run `umbra setup` to choose one, pass -m provider/model, for example -m anthropic/claude-haiku-5-5 or -m local/qwen, or set model in ~/.umbra/config.toml
umbra: stdin is not a terminal, so Umbra cannot ask before running commands. Pass --yolo to run without asking, or --mode refuse to refuse every command
umbra: no task given. Pass it as an argument or with -t
umbra: unknown provider 'nonsuch'. Known providers: anthropic, local, ollama, openai, openrouter, replay
umbra: model 'qwen' needs a provider prefix, for example local/qwen
```

| Message | Fix |
|---|---|
| `stdin is not a terminal, so Umbra cannot ask before running commands` | A script or a pipe started Umbra in confirm mode. Pass `-y`, or `--mode refuse`. |
| `no task given` | Pass the task as words after the options, or with `-t`, when Umbra has no terminal to ask in. |
| `unknown provider` | The text before the first `/` of the model is not a provider. Use a name from the list, or define the provider in the configuration. |
| `model '...' needs a provider prefix` | Write the model as `provider/model`. A bare name works only for names that start with `claude`. |

A bad option is reported by the command line parser, for example `error: unexpected argument '--bogus' found`, and exits with 2. `umbra --help` lists the options. [Command line](command-line.md) lists every exit code, and [How it works](how-it-works.md) explains how a turn ends.

### A command the workspace guard refused

The model's command did not run, and the output it got back is:

```text
$ cat C:/Users/Public/desktop.ini
⎿  Not run. `C:/Users/Public/desktop.ini` is outside the working directory `/home/you/shop`. Work only inside the working directory. If something you need is not there, say so in your reply and stop looking for it elsewhere.
```

**Cause.** Before a command runs, Umbra reads the paths in its text. A path outside the working directory is refused, and the model is told so. This happens only when `environment.workspace_guard` is `block` or `ask`; the default is `off`. The guard applies in every mode.

**Fix.** Pick the one that fits:

- Start Umbra in a folder that holds what the task needs, with `--cwd <folder>` or by changing folder first.
- Type the path in your message. Umbra allows any path you typed.
- Allow a folder for every run: `environment.allowed_paths = ["/home/you/notes"]` in `~/.umbra/config.toml`.
- Set `environment.workspace_guard` to `ask` to be asked in confirm mode, or to `off` to run every command, in `~/.umbra/config.toml` or under Environment in `/settings`. The default is `off`.

The guard reads the command's text. A command that builds a path while it runs gets past it, so the guard keeps the model from wandering across the disk and is not a security boundary. See [Where commands run](environment.md).

### An MCP server did not connect

A server that does not start is named in the session, and the session carries on without it:

```text
▲ MCP server notes was not started: could not start MCP server 'no-such-program': program not found

▲ MCP server slow was not started: MCP server did not answer initialize within 2 seconds
```

`umbra mcp --connect` shows the same failures, one line for each server:

```text
$ umbra mcp --connect
notes                FAILED: could not start MCP server 'no-such-program': program not found
slow                 FAILED: MCP server did not answer initialize within 30 seconds
```

**Cause.** `program not found` means the `command` in the server's definition is not on your `PATH`. `did not answer initialize` means the program started and did not complete the MCP handshake within `mcp.startup_timeout_seconds`, which is 30 seconds by default. A server that first downloads its code, such as one started with `npx`, can need more time.

**Fix.**

1. Run the server's command by hand in a terminal. It should wait for input and print nothing, or print its own errors.
2. Read the server's error output in `~/.umbra/logs/mcp/<server name>.log`. Umbra replaces this file each time the server starts.
3. Raise the wait with `umbra config set mcp.startup_timeout_seconds 120`.
4. Check which file defines the server and whether `--no-mcp`, `--mcp <names>` or `umbra mcp disable` turned it off. `umbra mcp` lists every server, whether it is `on` or `off`, and the file it came from.
5. On Windows, a server started with `npx` runs through `cmd /c`, so Node must be on your `PATH` in the shell that started Umbra.

See [MCP](mcp.md).

### A session does not resume

These are the messages, each followed by the exit code 2:

```text
umbra: no session '999'. `umbra sessions --all` lists them, or pass the path of a trajectory file
umbra: no saved session in /home/you/empty. `umbra sessions --all` lists every folder's sessions
umbra: a session id is needed when stdin or stdout is not a terminal: umbra resume <id>
umbra: --fork needs --resume or --continue
```

**Cause.** `umbra sessions`, `umbra resume` and `--continue` look only at the sessions that started in the current folder. A session you started in another folder is not listed there. `umbra resume` with no id opens a picker, which needs a terminal. `--fork` copies a session, so it needs `--resume <id>` or `--continue` to name the session to copy.

**Fix.**

1. Run `umbra sessions --all` to list the sessions of every folder, then `umbra resume <id>`. The start of an id is enough.
2. Start `umbra resume` in the folder of the session, or pass `--cwd <folder>`.
3. A resumed session uses the model it was saved with, unless you pass `-m`. When that model's provider has no credential or no server on this machine, the resume ends with the errors above. Pass `-m provider/model` to carry on with another model.
4. A message that ends `has no system message, so it cannot be resumed` means the file is not a session journal. Pass the `.traj.journal.jsonl` file or the id.

See [Sessions](sessions.md).

### Git Bash is missing on Windows

Umbra runs commands with Git for Windows' `bash.exe`. It looks at `C:\Program Files\Git\bin\bash.exe`, then `C:\Program Files (x86)\Git\bin\bash.exe`, then for a `bash.exe` on your `PATH` that is not in the Windows folder. It never uses `C:\Windows\System32\bash.exe`, because that one runs the command inside WSL. When it finds none, Umbra prints no error and runs every command with `cmd /C`.

**Cause and what you see.** The model writes commands for bash, such as `ls` and `grep`, and `cmd` does not know them. The command fails with the text `cmd` prints, such as `'ls' is not recognized as an internal or external command, operable program or batch file.` The installer warned about this when it ran: `Umbra runs commands with Git Bash. Install Git for Windows: https://gitforwindows.org`.

**Fix.** Install [Git for Windows](https://gitforwindows.org) with its default folder, then start Umbra again. When Git is in another folder, add its `bin` folder to your `PATH`, or name the shell: `environment.shell = ["D:/Git/bin/bash.exe", "-c"]`. See [Where commands run](environment.md) and [Getting started](getting-started.md).

### Garbled colors, or a terminal that does not draw the fullscreen view

You see strings such as `[38;2;` in the text, a blank screen, or a view that repaints in the wrong place.

**Cause.** Umbra opens the fullscreen view only when stdin and stdout are both a terminal, the run is not `--quiet`, `TERM` is not `dumb`, and the terminal understands ANSI codes. An old console window or a terminal that does not draw the alternate screen shows the codes as text.

**Fix.**

- On Windows, use Windows Terminal or another terminal that understands ANSI codes.
- Print inline below the prompt with `umbra --no-fullscreen`, `umbra config set fullscreen false` or `UMBRA_FULLSCREEN=0`.
- Turn colors off with `NO_COLOR=1`. A pipe, `--quiet` and `TERM=dumb` always get the inline view.
- Turn mouse reporting off with `--no-mouse` or `UMBRA_MOUSE=0` when a mouse move prints characters.
- Turn the status bar off with `--no-status-bar` when it draws in the wrong place.

See [The terminal view](terminal.md).

### A project hook is waiting for approval

A hook in a project's `.umbra/config.toml` runs only after you approve it. When nobody can be asked, such as with `-t` or in an editor, the hook does not run and Umbra prints:

```text
umbra: 1 project hook in /home/you/shop/.umbra/config.toml is not approved and did not run. Run `umbra hooks trust` in this folder to approve them
```

In a terminal Umbra shows the hooks and asks once:

```text
This project defines hooks in /home/you/shop/.umbra/config.toml:
  pre_tool_use "no push" [tool bash; command /git push/]: echo 'pushing is not allowed here' >&2; exit 2
Run these hooks? They run commands on this machine. [y] yes and remember, [Enter] skip for this session:
```

**Cause.** Anyone who can change the project can change its hooks, so Umbra asks before it runs commands a project defines.

**Fix.** Read the hooks, then approve them. `umbra hooks list` shows each hook and `(not approved)` beside its file, and `umbra hooks trust` approves them:

```text
$ umbra hooks list
pre_tool_use "no push" [tool bash; command /git push/]
  run: echo 'pushing is not allowed here' >&2; exit 2
  file: /home/you/shop/.umbra/config.toml (not approved)

$ umbra hooks trust
Approving these hooks for /home/you/shop:
  pre_tool_use "no push" [tool bash; command /git push/]: echo 'pushing is not allowed here' >&2; exit 2
Approved. They run in new sessions in this project until the hooks change.
```

A change to the hooks in the file needs a new approval. `--trust-project-hooks` runs them for one run and records nothing. See [Hooks](hooks.md).

## Where to go next

- [Getting started](getting-started.md): install Umbra, choose a model and run a first task.
- [Files Umbra keeps](files.md): where each file is and whether it is safe to delete.
- [Command line](command-line.md): every command, option, environment variable and exit code.
