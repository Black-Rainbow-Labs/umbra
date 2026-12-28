# Editors and the Agent Client Protocol

`umbra acp` runs Umbra as an agent inside an editor that speaks the
[Agent Client Protocol](https://agentclientprotocol.com) (ACP), such as Zed, a JetBrains IDE or
Unluminous. This page shows how to add Umbra to each editor, what Umbra does in the editor, and, in the
last section, the messages the editor and Umbra exchange. The design and the reasons for it are in
[the ACP and distribution design](../tasks/umbra-acp-distribution-tdd.md).

## Before you add Umbra to an editor

The editor starts the `umbra` program, so Umbra must be installed and must have a model to ask.

1. Install Umbra. [Getting started](getting-started.md) shows how.
2. Run `umbra setup` once in a terminal. It asks for a provider and a model and saves them in
   `~/.umbra/config.toml`. [Models and credentials](providers.md) explains the providers.

If the editor starts Umbra with no model set, the editor shows a sign in request. See
[Choosing a model](#choosing-a-model).

## Adding Umbra to an editor

Each editor has a list of agents it starts. Add Umbra to the list with the command `umbra` and the
argument `acp`.

### Zed

Add this to Zed's `settings.json`:

```json
{
  "agent_servers": {
    "Umbra": { "type": "custom", "command": "umbra", "args": ["acp"] }
  }
}
```

### JetBrains IDEs

Add this to `~/.jetbrains/acp.json`:

```json
{
  "agent_servers": {
    "Umbra": { "command": "umbra", "args": ["acp"] }
  }
}
```

### Unluminous

Unluminous 1.10 or newer can run Umbra. Add an endpoint in Settings, AI Configuration, with the wire
`acp`, the command `umbra` and the argument `acp`. Umbra is not in the ACP registry yet, so
`settings acp-add umbra` does not find it.

### Other editors

Use the command `umbra` and the argument `acp`.

### When the editor cannot find umbra

Use the full path to `umbra` as the command if the editor does not see the same `PATH` as your
shell. This is common for an editor started from the macOS Dock. `which umbra` on macOS and Linux and
`where umbra` on Windows print the path.

### Options of umbra acp

The options of `umbra acp` go after `acp` in the `args` list, for example
`"args": ["acp", "-m", "anthropic/claude-haiku-5-5"]`.

| Option | Meaning |
|---|---|
| `-m provider/model` | The model for new sessions, in place of the one in `~/.umbra/config.toml` |
| `--effort <level>` | How much the model thinks. See [Thinking effort](effort.md). |
| `--yolo`, `--mode confirm\|yolo\|refuse` | The mode a new session starts in. The default is `confirm`, or the `mode` in the config. |
| `-l <dollars>`, `--cost-limit <dollars>`, `--step-limit <n>` | Limits for each turn |
| `-c <file>` | More config files |
| `--text`, `--finish <style>`, `--docker <image>`, `--no-memory` | The same as for a terminal run |
| `--no-mcp`, `--mcp a,b`, `--no-skills`, `--no-instructions`, `--no-source <name>` | Choose what Umbra finds. See [Where files are found](discovery.md). |
| `--no-hooks`, `--trust-project-hooks` | Hooks. See [Hooks](#hooks). |
| `--setup` | Runs `umbra setup` in a terminal and does not serve ACP |

`--cwd` is accepted and ignored. Each session works in the folder the editor gives it.
[Command line](command-line.md) lists the options a terminal run takes.

### Choosing a model

A session needs a model and a credential for it. Umbra looks for them the way a terminal run does:
`-m`, then `model` in `~/.umbra/config.toml` or the project's `.umbra/config.toml`, then
`UMBRA_MODEL`. When there is none, `session/new` answers error `-32000`, which the editor shows as
a request to sign in. The sign in methods Umbra offers are:

| Method | Type | What it does |
|---|---|---|
| `umbra-config` | `agent` | Checks the configured model again, after you set it yourself |
| `umbra-setup` | `terminal` | The editor runs `umbra acp --setup` in a terminal. You pick a provider and a model, and Umbra saves them in `~/.umbra/config.toml`. |

`umbra-setup` is offered only to an editor that says it can run a terminal sign in
(`clientCapabilities.auth.terminal`).

The editor's model picker lists three kinds of models:

| Models in the picker | Where they come from |
|---|---|
| The session's model | `-m`, `model` or `UMBRA_MODEL` |
| The models in `models` | The `models` list in the config |
| Every model in `umbra models` | Each provider that points at its model maker's own API and has a credential, such as `claude-desktop/claude-haiku-5-5` |

A provider whose `base_url` is another host, such as a gateway, offers only the models the config
names:

```toml
model = "anthropic/claude-sonnet-5-5"
models = ["anthropic/claude-haiku-5-5", "local/qwen", "openrouter/openai/gpt-5"]
```

## What you get in the editor

Each message you send in the editor is one turn. Umbra runs the agent loop until the model replies
without asking for a command, a limit is reached, or you cancel. [How it works](how-it-works.md)
describes the loop.

### Modes

A session starts in the mode `--mode` or the config sets, and `confirm` when neither does. The editor
shows the mode as a choice named Mode and lets you change it during the session.

| Mode | What happens when the model asks to run a command or call an MCP tool |
|---|---|
| `confirm` | The editor asks you. The choices are Allow, Always allow and Reject. |
| `yolo` | Umbra runs it without asking. |
| `refuse` | Umbra refuses it without asking, unless `whitelist_actions` in the config allows the command. |

**Always allow** remembers the program the command starts (its first word, after any `cd folder &&`),
or the MCP tool, for the rest of the session. `whitelist_actions` in the config applies too. A command
you reject is not run, and the model is told that you rejected it. [Modes](modes.md) explains the
modes in a terminal.

#### Plan mode in an editor

The mode choice offers `plan` besides `confirm`, `yolo` and `refuse`, both in `modes` and in the `mode`
config option. In `plan` mode, Umbra plans each prompt first. Commands that the model runs while it
plans follow the `confirm` or `yolo` choice the session had before. The plan guard refuses commands
that write files, as [Plan mode](plan-mode.md) describes.

When the plan is ready, Umbra asks with `session/request_permission`.

| Part of the request | Value |
|---|---|
| Tool call kind | `switch_mode` |
| Title | `Ready to carry out the plan` |
| Content | The plan |
| Option `approve` | "Approve the plan" |
| Option `reject` | "No, keep planning" |

An approval leaves the `plan` mode. Umbra sends `current_mode_update` and `config_option_update`,
and the work runs in the same prompt. A refusal ends the prompt, and the next prompt revises the
plan.

### Effort

When the model takes effort levels, the editor shows a choice named Effort with `default` and the
levels the model takes. Changing it takes effect from the next model call. A model switch keeps the
setting and updates the list of levels. [Thinking effort](effort.md) explains what each level sends.

### Images

An editor that can attach images sends them in the prompt, and Umbra scales them the way it scales
`-i` images. An image path written in the text of a prompt is attached too. [Images](images.md)
explains which models accept images and the settings. A client that shows camera or screen pictures
can set `images.keep = "turn"`, so no picture is saved.

### Sessions

Every ACP session is an ordinary Umbra session. Umbra saves it after every step as a journal in
`~/.umbra/trajectories/` and lists it in `~/.umbra/sessions/`. The editor can list, open, resume and
close sessions. The title of a session is the first line of the first message you send, cut to 80
characters. When an editor sends its own instructions in a block before your message, the title comes
from your message.

A session started in an editor continues in a terminal with `umbra --resume <id>`, and a terminal
session continues in an editor the same way. `umbra export <id>` writes a session as a trajectory
JSON file. [Sessions](sessions.md) explains saving and resuming.

### Replies as they are written

Umbra sends the model's text to the editor piece by piece while the model writes it, and the model's
thinking too when the provider sends it. A provider with `stream = false` gives Umbra the whole reply
at once, and the editor gets it as one message without the thinking. See
[The text of a reply](#the-text-of-a-reply) for the messages.

### Cancel

Cancel in the editor stops the running command and everything it started, or the model call, the
same way Ctrl+C does in a terminal. While a reply is streaming, no more of its text is sent and Umbra
closes the request, so the model server can stop generating. The part of the reply that was already
sent is not kept in the conversation, so the model does not see it later. The next message carries on
in the same session.

### Slash commands and skills

After the first `session/new`, Umbra sends the editor the list of your custom commands and skills. The
editor offers them when you type `/`. A command shows the input hint `arguments` and a skill shows
`what to do`. A message that starts with `/name` is expanded the way it is in a terminal. See
[Slash commands](slash-commands.md) and [Skills](skills.md). The built in commands of the terminal
view, such as `/model`, belong to the terminal view. The editor has its own pickers for the model, the
mode and the effort.

### MCP servers

Umbra finds MCP servers for the session's folder with the same files a terminal run reads. The
editor can also pass servers of its own in `session/new`. An editor server replaces a found server of
the same name. See [MCP](mcp.md).

### Adding to the system prompt

A program that starts `umbra acp` can add text to the end of the system prompt. It passes
`_meta.umbra.systemPromptAppend` in `session/new`:

```json
{"cwd": "/home/you/app", "mcpServers": [], "_meta": {"umbra": {"systemPromptAppend": "You help with the shop's orders."}}}
```

A value that is not text is refused with error `-32602`. `session/load` and `session/resume` keep the
system prompt the session was saved with. Sub agents do not get the addition. Umbra does not write
the text to a file when `sessions.save` is `false`. A saved session has it in its journal, as part of
the system prompt.

### Memory in a program of your own

The answers to `session/new`, `session/load` and `session/resume` say in `_meta.umbra.memory` whether
the session has memory: `enabled`, `available`, and `reason`, which says why the store did not open.
See [Encrypting the store](memory.md#encrypting-the-store) and
[Notes without saved sessions](memory.md#notes-without-saved-sessions).

### Running without a shell

A program that starts `umbra acp` for work that needs no shell can turn off `bash` and `edit` in a
config file and pass the file with `-c`:

```toml
[tools]
disabled = ["bash", "edit"]
```

The model is then offered only the MCP tools and any other built in tool that is on, and the system
prompt says that the session has no shell. See
[Tools and what the model reads back](configuration.md#agent-tools-and-what-the-model-reads-back).

### Hooks

An ACP session runs the [hooks](hooks.md) in `~/.umbra/config.toml` and in `-c` files, and `run_mode`
in the hook input is `acp`. Nobody can be asked about the hooks in a project's `.umbra/config.toml`,
so Umbra runs them only when they are already approved. Unapproved project hooks do not run, and the
session shows a notice that names `umbra hooks trust`. Run `umbra hooks trust` in the project folder
once, or start `umbra acp --trust-project-hooks`. A `pre_tool_use` hook that answers `ask` follows
the session's mode.

### What Umbra does not use

Umbra runs every command itself in the session's shell, and it edits files with those commands. It does
not use the editor's file system methods (`fs/read_text_file`, `fs/write_text_file`) or its terminals
(`terminal/create`). It sends no `plan` updates, because it keeps no step list.

## Trying it by hand

You can talk to `umbra acp` from a shell. Send one JSON message on stdin. This is the answer to
`initialize` from Umbra 1.3.0:

```text
$ printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1}}' | umbra acp
{"id":1,"jsonrpc":"2.0","result":{"agentCapabilities":{"loadSession":true,"mcpCapabilities":{"http":true,"sse":true},"promptCapabilities":{"audio":false,"embeddedContext":true,"image":true},"sessionCapabilities":{"close":{},"list":{},"resume":{}}},"agentInfo":{"name":"umbra","title":"Umbra","version":"1.3.0"},"authMethods":[{"description":"Uses the model in ~/.umbra/config.toml or the -m option, with ANTHROPIC_API_KEY, your Claude Code login, another provider's API key, or a local model server","id":"umbra-config","name":"Use Umbra's configured model","type":"agent"}],"protocolVersion":1}}
```

When no model is set, `session/new` answers with the sign in error:

```text
{"error":{"code":-32000,"message":"no model set. Run `umbra setup` to choose one, pass -m provider/model, for example -m anthropic/claude-haiku-5-5 or -m local/qwen, or set model in ~/.umbra/config.toml. Run `umbra setup` in a terminal, or pick the \"Set up Umbra in a terminal\" sign in"},"id":2,"jsonrpc":"2.0"}
```

The integration tests in [tests/acp.rs](../tests/acp.rs) drive every request below against the real
binary with a scripted model.

## Protocol reference

The editor starts the program and sends JSON-RPC 2.0 messages on its stdin, one per line. Umbra
answers on stdout and writes its own log lines to stderr. Nothing else is written to stdout.

### What initialize answers

| Field | Value |
|---|---|
| `protocolVersion` | `1` |
| `agentInfo` | `name` `umbra`, `title` `Umbra`, and the version |
| `agentCapabilities.loadSession` | `true` |
| `agentCapabilities.promptCapabilities` | `image` `true`, `audio` `false`, `embeddedContext` `true` |
| `agentCapabilities.mcpCapabilities` | `http` `true`, `sse` `true` |
| `agentCapabilities.sessionCapabilities` | `list`, `resume` and `close` |
| `authMethods` | `umbra-config`, and `umbra-setup` for an editor that can run a terminal sign in |

### Requests

| Request | What Umbra does |
|---|---|
| `session/new` | Starts a session in `cwd`, which must be an absolute path to a folder that exists. Instructions, skills, commands and MCP servers are found for that folder, and the editor's `mcpServers` are added. `_meta.umbra.systemPromptAppend` [adds to the system prompt](#adding-to-the-system-prompt). The answer lists the models twice: as `models` (`availableModels` and `currentModelId`) for `session/set_model`, and as the `model` entry of `configOptions` for `session/set_config_option`. |
| `session/prompt` | Runs one turn. See [A turn](#a-turn). |
| `session/cancel` | A notification that cancels the running turn |
| `session/load` | Opens a saved session and sends its history: your messages, the model's text, each action with its output, each final answer |
| `session/resume` | Opens a saved session without sending the history |
| `session/list` | The saved sessions, for `cwd` when given. Each has `sessionId`, `cwd`, `title` and `updatedAt`, a time in UTC. |
| `session/close` | Cancels the session's turn, stops its MCP servers, and stores the session in memory with its notes pass |
| `session/set_mode` | Changes the mode to `confirm`, `yolo`, `refuse` or `plan` |
| `session/set_model` | Changes the model from the next model call, as `modelId` |
| `session/set_config_option` | Changes `mode`, `model` or `effort`, as `configId` and `value`. The answer is the new `configOptions`. A level the model does not take is refused. |

`configOptions` has an entry for `mode`, one for `model`, and, when the model takes effort levels, a
third entry `effort` in the `thought_level` category.

The editor's `mcpServers` entries are `stdio` by default, or `http` or `sse`, with `args`, `env` and
`headers` as lists of `{name, value}`. An entry with no name, command or URL is skipped with a line on
stderr.

### The content of a prompt

| Block in the prompt | What Umbra does |
|---|---|
| `text` | Joins the text blocks with a blank line |
| `resource_link` | Adds `File: <path>` |
| `resource` with text | Adds `File: <path>` and the text in a fence |
| `resource` that is binary | Adds `File: <path> (binary, not included)` |
| `image` | Decodes it and scales it like an `-i` image |
| Any other type | Drops it and sends the thought `a <type> block in the prompt was not used` |

A `file://` URI becomes a path.

### A turn

Each `session/prompt` is one turn. With `finish = "submit"` the turn ends when a command prints the
submit line.

| What happens | What Umbra sends |
|---|---|
| The first prompt of a session | `session_info_update` with the title |
| The model writes its reply | `agent_message_chunk` for each piece of text and `agent_thought_chunk` for each piece of thinking, as they arrive |
| The reply is complete | `usage_update` (`used`, `size`, and `cost` as `{amount, currency: "USD"}`). With `stream = false`, one `agent_message_chunk` with the whole text follows it |
| A reply is dropped after some of its text was sent | `notice` with the title `reply dropped`, or `agent_thought_chunk` when the editor does not support notices |
| The model asks for a command | `tool_call` with `kind: execute`, the first line of the command cut to 200 characters as `title`, and the whole command in `rawInput.command` |
| The model asks for an MCP tool | `tool_call` with `kind: other` and `server.tool` as `title` |
| The arguments of a tool call are complete | Its `tool_call` with `status: pending`, while the model goes on writing the rest of its reply. Nothing runs and no permission is asked before the reply is complete. Providers of the kind `openai` with `stream` on do this. With others the `tool_call` comes after the reply |
| A reply is not used after such a `tool_call` | `tool_call_update` with `failed` and the reason, before the next reply starts |
| Confirm mode | `session/request_permission` for each action, with the options below |
| Refuse mode | No permission request. An action that is not allowed fails at once. |
| The action starts | `tool_call_update` with `status: in_progress` |
| The action ends | `tool_call_update` with `completed` or `failed`, the output (at most 20,000 characters) and `rawOutput` |
| An action is not run | `tool_call_update` with `failed` and the reason |
| A compaction, a format error | `notice` when the editor supports notices, otherwise `agent_thought_chunk` |
| The model replies with no command | The reply has already gone as `agent_message_chunk`, and the `session/prompt` answer is `end_turn` |
| A command prints the submit line (`finish = "submit"`) | `agent_message_chunk` with the submitted output, then `end_turn` |

#### The text of a reply

The pieces of a reply join to its whole text, without white space at its start or end. Umbra does not
send the whole text again after the pieces. White space at the end of a piece is sent with the next
piece. These are two pieces of one reply:

```text
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"1798260976027","update":{"content":{"text":"Sunlight","type":"text"},"sessionUpdate":"agent_message_chunk"}}}
{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"1798260976027","update":{"content":{"text":" entering","type":"text"},"sessionUpdate":"agent_message_chunk"}}}
```

Umbra drops a reply that has already sent text in three cases, and asks the model again:

| Case | What Umbra sends |
|---|---|
| The model call failed part way, and Umbra sends the request again | `reply dropped`: `the model call failed part way; the reply starts again` |
| The reply reached the provider's `reply_limit` | `reply dropped`: `the reply reached the reply limit; asked the model to act now` |
| The reply could not be read | `format error`, with the reason |

The next `agent_message_chunk` after one of these starts a new reply.

The options of `session/request_permission` are `allow` (Allow), `allow-always` (Always allow
`<program>` commands, or `<server>.<tool>`) and `reject` (Reject). A reject sends the model
`Commands not executed. The user rejected your commands.`

| How the turn ended | `stopReason` |
|---|---|
| The model replied, or a command submitted | `end_turn` |
| The step, cost or time limit | `max_turn_requests` |
| `session/cancel` | `cancelled` |
| The model's replies could not be read several times in a row (`max_consecutive_format_errors`, 3 by default) | `end_turn`, with a message saying so |
| The model call failed | an error answer, `-32603`, with the provider's message |

When a turn stops for a limit, Umbra sends one of these as `agent_message_chunk`: `The step or cost limit for this turn was reached. Send another message to carry on.` or `The time limit for this turn was reached. Send another message to carry on.`

### Error codes

| Code | When |
|---|---|
| `-32700` | A line was not JSON |
| `-32600` | A request came before `initialize` (`initialize first`), or a message was not JSON-RPC |
| `-32601` | An unknown method (`Umbra has no method <name>`) |
| `-32602` | Wrong parameters, such as `cwd is required`, `cwd must be an absolute path, not <cwd>`, `no folder <cwd>`, `no config option <id>`, `no mode <id>` or `no sign in method <id>` |
| `-32002` | An unknown session (`no session <id>`), with `data.sessionId` |
| `-32000` | No model or no credential. The editor shows a sign in request. |
| `-32603` | The model call failed |

### Shutdown

When the editor closes stdin, Umbra cancels and closes every session and waits at most 30 seconds for
them to stop their commands, MCP servers and containers and to store themselves in memory. The wait
covers the sessions that `session/close` closed earlier as well. A closing session runs the memory
notes pass, which is one model call. A session whose notes pass did not finish before the process
ended gets it later. See [Memory](memory.md#2-notes).
