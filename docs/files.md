# Files Umbra keeps

This page lists every file and folder Umbra reads or writes in your home folder and in a project. For each one it says what the file holds, when Umbra writes it, whether you can delete it, and which page explains the feature. Read it when you want to know where something is stored, what to back up, or what to clean up.

## A home folder after a few runs

Umbra keeps its own files in one folder, `~/.umbra`. On Windows that is `.umbra` in your user folder. This listing is the folder after `umbra setup`, three runs with a scripted model, one MCP server, one approved project hook and one update check. The runs used the `replay` provider and a fake home folder, so the listing contains no real work.

```text
~/.umbra
├── config.toml
├── control/
├── logs/
│   └── mcp/
│       └── files.log
├── memory/
│   ├── memory.rdb
│   └── memory.rdb-wal.0000000001
├── sessions/
│   ├── 1796594090732.json
│   ├── 1796594118259.json
│   └── 1796594350431.json
├── telemetry/
│   ├── breadcrumb.txt
│   └── id.txt
├── trajectories/
│   ├── 1796594090732.traj.journal.jsonl
│   ├── 1796594118259.traj.journal.jsonl
│   ├── 1796594350431.traj.hooks.jsonl
│   ├── 1796594350431.traj.journal.jsonl
│   └── 1796594350431.traj.outputs/
│       └── 5.txt
├── trusted-hooks.json
└── update.json
```

Each run has a session id, which is the time the session started in milliseconds since 1970. The id names the files of that session: `sessions/<id>.json` and every file in `trajectories/` that starts with `<id>.traj`.

## Files in the home folder

| Path in `~/.umbra` | What it holds |
|---|---|
| `config.toml` | Your settings, including any MCP servers (`[mcp_servers.<name>]`) and hooks you define in it. Written by `umbra setup`, `umbra config set`, `umbra mcp enable` and `disable`, and the `/config` view. |
| `sessions/<id>.json` | One small record per session: its folder, model, first task, title, summary, status, number of model calls, cost and agent time. |
| `trajectories/<id>.traj.journal.jsonl` | The session journal. It holds every message of the session, one line for each step. |
| `trajectories/<id>.traj.json` | The whole session as one JSON file in mini-swe-agent's trajectory format. |
| `trajectories/<id>.traj.hooks.jsonl` | One line for each hook run in the session. |
| `trajectories/<id>.traj.hooks/` | The full text of hook output that was too long to send to the model, in `hook-output-<n>.txt`. |
| `trajectories/<id>.traj.outputs/` | The full text of command output that was too long to send to the model, in `<n>.txt`. |
| `trajectories/<id>.traj.agents/` | The journal of each [sub agent](sub-agents.md) of the session, in `<n>.traj.journal.jsonl`, and its whole report in `<n>.traj.report.md` when the report was too long for its result. |
| `control/<id>/` | `state.json` and `requests.jsonl`, which `umbra session` uses to reach a running session. |
| `memory/memory.rdb` and `memory/memory.rdb-wal.<n>` | The memory store and its write ahead log. Both are encrypted when Umbra has a [memory key](memory.md#encrypting-the-store). |
| `logs/mcp/<server>.log` | The error output of one MCP server that Umbra starts as a program. |
| `logs/memory.log` | One line for each memory notes pass that failed, with the session id and the reason. It holds no text of a session or a note. |
| `telemetry/` | The usage statistics client id (`id.txt`), the last feature that started (`breadcrumb.txt`), `crash.txt` after a crash, and requests waiting to be sent (`spool-<process id>-<n>.jsonl`, and `sending-<process id>-<name>` while a process posts one). |
| `update.json` | The result of the last check for a newer release. |
| `trusted-hooks.json` | The project folders whose hooks you approved, each with a SHA-256 of the approved hooks. |
| `mcp.json` | MCP servers for every project, in Claude Code's format. You write it. |
| `UMBRA.md` | Instructions for every project. A line that names another file with `@path` imports that file. You write it. |
| `skills/` and `commands/` | Skills and slash commands for every project. You write them. |

The last three rows hold files you create. Umbra reads them and never writes them. The folders `skills/` and `commands/` do not exist until you make them.

### When Umbra writes each file, and what happens if you delete it

| Path in `~/.umbra` | When Umbra writes it | If you delete it |
|---|---|---|
| `config.toml` | When you run one of the commands above or change a setting in `/config`. A key you paste into `umbra setup` or set with `umbra config set providers.<name>.api_key` is stored as plain text. | Umbra uses its defaults and asks for a model again. A key stored in the file is gone. See [Configuration](configuration.md). |
| `sessions/<id>.json` | Umbra creates it empty when the session gets its id. It writes the record at the first save of the session, then after a step only when 30 seconds have passed since the last write, and always when a turn ends, when the run ends and after Ctrl+C. `umbra sessions` and `umbra resume` also update the record of an unfinished session from its journal when the journal is newer. | The session no longer appears in `umbra sessions`, `umbra resume` or an editor's session list. The journal is still there, and `umbra resume <path of the journal>` opens it. See [Sessions](sessions.md). |
| `trajectories/<id>.traj.journal.jsonl` | After every step of the session. | The session cannot be resumed or exported. Memory notes already made from it stay in the memory store. |
| `trajectories/<id>.traj.json` | Only when asked for: with `-o <file>`, with the `output` setting, or with `umbra export <id>`. | `umbra export <id>` writes it again from the journal. |
| `trajectories/<id>.traj.hooks.jsonl` | When a hook runs. | `umbra hooks log` answers `no hook runs are recorded` for that session. See [Hooks](hooks.md). |
| `trajectories/<id>.traj.hooks/` | When a hook prints more than `hooks.output_limit_chars` characters. | The model keeps the text it was sent, and the full text is gone. |
| `trajectories/<id>.traj.outputs/` | Only when `output_spill = true`. A command output over 10,000 characters is saved here whole, and the model is told the file name. | In a resumed session the model can no longer read a saved output back. |
| `control/<id>/` | When a terminal session starts. Umbra removes it when the session ends, and removes the folders of sessions that ended without cleaning up when the next session starts. | Safe when no session is running. While a session runs, `umbra session` uses this folder. See [Command line](command-line.md). |
| `memory/` | When memory is on, as sessions are indexed and when you run `/remember`. With `sessions.save = false`, only when a note is saved. | Delete the whole folder, never one file of it. All memory is gone, and `umbra memory reindex` builds the session text again from the journals. See [Memory](memory.md). |
| `logs/mcp/<server>.log` | Each time the server starts. The file is replaced, not added to. | Nothing is lost. The file is the place to look when a server does not connect. |
| `logs/memory.log` | When a memory notes pass fails. Each failure adds one line. | Nothing is lost. The next failure starts a new file. |
| `telemetry/` | On each run when usage statistics are on. | Umbra makes a new client id on the next run. See [Usage statistics and privacy](privacy.md). |
| `update.json` | When Umbra checks for a release, when you run `umbra update --check`, and when you choose **Remind me tomorrow** or **Skip this version**. | The next fullscreen session checks at once, and a version you skipped is offered again. |
| `trusted-hooks.json` | When you approve a project's hooks. | Umbra asks again before it runs a project's hooks. |
| `mcp.json`, `UMBRA.md`, `skills/`, `commands/` | Never. | Umbra no longer finds what they define. |

A listing of `update.json`, from the run above:

```json
{
  "checked_at": 1796594088,
  "latest": "1.3.0",
  "skipped": "",
  "remind_after": 0
}
```

### What is private

Three kinds of file hold text you may not want to share.

- `config.toml` holds any API key you pasted into `umbra setup` or set with `umbra config set`.
- Every journal in `trajectories/` holds the prompts you typed, the replies, and the output of every command.
- `memory/` holds the text of earlier sessions and the notes made from them, unless the store is [encrypted](memory.md#encrypting-the-store).

Do not attach these files to a bug report or copy them into a repository.

## Files in a project

Umbra finds the project root as the nearest folder, at or above the folder you start Umbra in, that holds `.git`. When there is none, the folder you start in is the root.

| Path in the project | What it holds | Who writes it |
|---|---|---|
| `.umbra/config.toml` at the project root | Settings for this project. They override `~/.umbra/config.toml`. Hooks in this file need your approval. | You. `umbra config set --project`, `umbra mcp enable --project`, `umbra mcp disable --project` and the `/config` view with Ctrl+T also write it. |
| `.umbra/mcp.json` at the project root | MCP servers for this project, in Claude Code's format. | You. |
| `UMBRA.md` in each folder from the project root down to the folder you start in | Instructions the model reads. | You. |
| `.umbra/skills/<name>/SKILL.md` in each folder from the folder you start in up to the project root | A skill. | You. |
| `.umbra/commands/<name>.md` at the project root | A slash command. | You. |

Umbra writes no other file in a project. The files the model creates or changes by running commands, and the file named by `-o`, are the only other changes. Deleting any file in the table removes the setting, server, instruction, skill or command it defines, and nothing else. [Where files are found](discovery.md) gives the order Umbra reads them in, and [Skills](skills.md), [MCP](mcp.md) and [Hooks](hooks.md) explain the three features that have their own files.

## Files from other tools that Umbra reads

Umbra reads these files and never writes them.

| File | Why Umbra reads it |
|---|---|
| `~/.claude/.credentials.json`, or the `Claude Code-credentials` Keychain entry on macOS | The Claude Code login, used for the `anthropic` provider when no key is set. See [Models](providers.md). |
| The instruction files, skills, slash commands and MCP server files of Claude Code, Codex, Gemini CLI, opencode, Cursor, Copilot, Windsurf, Cline, VS Code and Claude Desktop | Umbra uses what you already set up for those tools. See [Where files are found](discovery.md). |

## Temporary files

| File | What it is |
|---|---|
| `umbra-shell-<process id>-<n>.sh` in the system temp folder | The state of the persistent shell: the working folder and the exported variables that carry over from one command to the next. Umbra removes it when the session ends. |
| `umbra-command-<process id>-<n>.sh` in the system temp folder | One command written to a script file so a long command or a backslash reaches the shell whole. Umbra removes it when the command ends. |
| `.umbra-update-<process id>` next to the `umbra` program | Where `umbra update` unpacks the new release. Umbra removes it when the update ends. |
| `umbra.exe.old` next to `umbra.exe` | On Windows, the program that `umbra update` replaced. Umbra removes it the next time it starts. |

[Where commands run](environment.md) explains the persistent shell and the command file.

## Where to go next

- [Sessions](sessions.md): resume, copy and export the files in `trajectories/`.
- [Configuration](configuration.md): every setting in `config.toml`.
- [Usage statistics and privacy](privacy.md): the files in `telemetry/`.
- [Common questions and troubleshooting](troubleshooting.md): what to do when a file is missing or wrong.
