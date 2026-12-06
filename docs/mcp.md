# MCP

The [Model Context Protocol](https://modelcontextprotocol.io) (MCP) lets a program offer tools to a
model. Umbra is an MCP client. It starts the servers it finds, asks each one for its tools, offers
those tools to the model next to `bash`, and runs a tool when the model calls it. This page shows how
to add a server, where Umbra looks for server files, how to turn servers on and off, and what happens
when a server fails. The last section describes the protocol messages for readers who need them.

An MCP server is a program that Umbra starts, or a web address Umbra connects to. Each server has a
name. The tools of a server are named `mcp__<server>__<tool>`.

## Add a first server

This example adds a small server that looks up tickets. Its program is `tools/tickets-server.js` in
the project, and [the end of this section](#the-server-program-used-in-this-example) shows the file.
Any MCP server works the same way. Put the server in `.mcp.json` at the project root:

```json
{
  "mcpServers": {
    "tickets": { "command": "node", "args": ["${workspaceFolder}/tools/tickets-server.js"] }
  }
}
```

`.mcp.json` is the file Claude Code uses, so Claude Code reads it too. To add the server for Umbra
only, put the same text in `.umbra/mcp.json`. [Setting up a server only for Umbra](#setting-up-a-server-only-for-umbra)
shows the TOML form. `${workspaceFolder}` is the project root. A relative path in `args` is relative to
the folder Umbra runs in, which may be a subfolder of the project, so a path to a file in the project
starts with `${workspaceFolder}`.

Check that Umbra found the server:

```text
$ umbra mcp
2 MCP servers (first one found wins for each name). `umbra mcp enable <name>` and `umbra mcp disable <name>` change which start.

tickets              on   claude          Project /home/you/dev/shop/.mcp.json
    stdio: node /home/you/dev/shop/tools/tickets-server.js (0 env vars)
wiki                 on   cursor          User /home/you/.cursor/mcp.json
    http: https://wiki.example.com/mcp (1 headers)
```

The second server, `wiki`, comes from a Cursor file in the home folder. Umbra reads it with no setup.
Each line shows the server name, `on` or `off`, the tool whose file holds the server, whether the file
is in your home folder (`User`) or in the project (`Project`), and the path. The second line is the
transport: the program Umbra starts, or the web address it connects to.

Check that the server starts and list its tools. `--mcp tickets` starts only the server named
`tickets`:

```text
$ umbra mcp --connect --mcp tickets
tickets              connected, protocol 2025-06-18, 2 tools

mcp__tickets__search_tickets                       Find tickets by text in the title.
mcp__tickets__get_ticket                           Read one ticket by its number.
```

The model receives these two tools in every request of the next run. With `--text`, which asks for
actions in plain text, `umbra prompt --connect --mcp tickets --text "find ticket 42"` prints the part
of the system prompt that lists them:

```text
These MCP tools are available. Each line gives the tool name, what it does, and its JSON Schema for arguments.

- mcp__tickets__search_tickets: Find tickets by text in the title.
  arguments schema: {"properties": {"text": {"type": "string"}}, "required": ["text"], "type": "object"}
- mcp__tickets__get_ticket: Read one ticket by its number.
  arguments schema: {"properties": {"number": {"type": "integer"}}, "required": ["number"], "type": "object"}
```

Start Umbra in the project and ask `what is ticket 42?`. The model calls
`mcp__tickets__get_ticket` with `{"number": 42}`. In confirm mode, Umbra asks you to approve the
call first. In yolo mode it runs at once, and in refuse mode it refuses.

### Setting up a server only for Umbra

To add a server that other tools do not read, put it in `~/.umbra/config.toml`, in
`<project>/.umbra/config.toml`, or in `~/.umbra/mcp.json` or `<project>/.umbra/mcp.json`:

```toml
[mcp_servers.files]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/home/me/projects"]

[mcp_servers.tickets]
type = "http"
url = "https://mcp.example.com/mcp"
headers = { Authorization = "Bearer ${TICKETS_TOKEN}" }
```

A server in `[mcp_servers]` wins over a server of the same name in any other file. `umbra mcp` shows a
server from this table as coming from `~/.umbra/config.toml`, even when it is defined in the
project's `.umbra/config.toml`.

### The server program used in this example

`tools/tickets-server.js` is a server of 27 lines. It answers `initialize`, `tools/list` and
`tools/call`, one JSON message per line on stdin and stdout:

```javascript
// A small MCP server over stdio. It answers initialize, tools/list and tools/call.
const readline = require("readline");

const tools = [
  { name: "search_tickets", description: "Find tickets by text in the title.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "get_ticket", description: "Read one ticket by its number.", inputSchema: { type: "object", properties: { number: { type: "integer" } }, required: ["number"] } },
];

const tickets = { 41: "Checkout total is wrong with two coupons", 42: "Order email has the wrong date" };

function reply(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function callTool(name, args) {
  if (name === "get_ticket") return `#${args.number}: ${tickets[args.number] || "not found"}`;
  const hits = Object.entries(tickets).filter(([, title]) => title.toLowerCase().includes(String(args.text).toLowerCase()));
  return hits.map(([number, title]) => `#${number}: ${title}`).join("\n") || "no tickets";
}

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  if (message.method === "initialize") reply(message.id, { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "tickets", version: "1.0.0" } });
  else if (message.method === "tools/list") reply(message.id, { tools });
  else if (message.method === "tools/call") reply(message.id, { content: [{ type: "text", text: callTool(message.params.name, message.params.arguments) }] });
});
```

## Where Umbra looks for servers

Umbra reads these files in this order. When the same server name appears in more than one file, the
first one found is used whole and the others are ignored. Claude Code resolves the same conflict the
same way. `<root>` is the project root, the nearest folder at or above the working folder that holds
`.git`.

| Order | File |
|---|---|
| 1 | `[mcp_servers]` in Umbra's own config files |
| 2 | `<root>/.umbra/mcp.json` |
| 3 | `<root>/.mcp.json` (Claude Code project scope) |
| 4 | This project's entry in `~/.claude.json` under `projects` (Claude Code local scope) |
| 5 | `<root>/.cursor/mcp.json` |
| 6 | `<root>/.vscode/mcp.json` |
| 7 | `<root>/.gemini/settings.json` |
| 8 | `<root>/opencode.json`, `<root>/opencode.jsonc` |
| 9 | `<root>/.codex/config.toml` |
| 10 | `~/.umbra/mcp.json` |
| 11 | `~/.claude.json` (Claude Code user scope) |
| 12 | Claude Desktop's `claude_desktop_config.json` |
| 13 | `~/.codex/config.toml` |
| 14 | `~/.gemini/settings.json` |
| 15 | `~/.cursor/mcp.json` |
| 16 | `~/.config/opencode/opencode.json` |

- Claude Desktop keeps its file in `~/Library/Application Support/Claude/` on macOS, and in the
  application data folder under `Claude/` on other systems (`%APPDATA%\Claude\` on Windows and
  `~/.config/Claude/` on Linux).
- `CODEX_HOME` moves the Codex folder, so row 13 is `$CODEX_HOME/config.toml` when it is set.
- A server entry that says `"enabled": false` or `"disabled": true` is skipped.
- `--no-source <name>` skips the files of one tool, and `--no-mcp` skips all of them.
  [Where files are found](discovery.md) lists the source names.

## Starting the servers

Umbra starts the servers in the background when it starts.

| Run | What happens at the start |
|---|---|
| The fullscreen view | The servers start on their own threads and Umbra does not wait. The `mcp` row of the header shows a spinner and `starting 2 of 5` until every server has answered. A server that becomes ready during a turn is offered from the next model call, and a dim line `mcp <server> ready, <N> tools` is added to the transcript. |
| An inline run at a terminal (`--no-fullscreen`) | The same: Umbra does not wait. A server that fails later prints one warning line. |
| A run with no terminal: a pipe, `-q`, ACP, and `UMBRA_FORCE_INTERACTIVE` over pipes | Umbra waits until every server is ready or has failed, or until `mcp.startup_timeout_seconds` plus 2 seconds have passed, before the first model call. A server that fails is listed on stderr. |

A prompt typed while the servers are still starting gets a reply at once. A server's tools are
offered from the first model call after the server is ready.

The `mcp` row of the header reads `starting 2 of 5` while any server starts, then `5 running`,
`4 running · 1 failed`, `3 running · 2 off`, `none` when no server is defined, or `off` when
`mcp.enabled = false`. The inline view shows `off`, `none`, `1 server` or `N servers`, because it
does not track the live state.

## The MCP panel

`/mcp`, or a click on the `mcp` row of the header, opens a panel in the fullscreen view. It has a
switch between **this session** and **all sessions**, then one row for each server: a checkbox, the
name, the state, the number of tools, and for a failed server the first line of the error.

```text
 MCP servers                       Space toggles · s switches scope · r restarts · Esc closes
   applies to  (•) this session   ( ) all sessions
 › [x] tickets          running    2 tools
   [ ] wiki             off
```

A server that is starting shows a spinner and the seconds since it began. A failed server shows
`✖ failed`, the first line of its error and `(<N>s ago)`. With no servers, the panel says
`No MCP server is defined. `umbra mcp` lists where Umbra looks.`

| Key | What it does |
|---|---|
| Up, Down, Tab, Shift+Tab | Move between servers |
| `s`, Left, Right, or a click on the `applies to` row | Switch between this session and all sessions |
| Space, or a click on a row | Tick or clear the selected server's checkbox |
| `r` | Start a failed server again |
| Enter | On a failed server, show the full error and the path of its log file. Enter again hides them. |
| Esc | Close the panel |

**This session.** The checkbox shows whether the server runs in this session. Clearing it closes the
server, and its tools are not sent with the next model call. The servers turned off are saved with
the session, so `umbra resume` turns them off again. The config file is not changed.

**All sessions.** The checkbox shows whether the config files let the server start. Changing it
writes `~/.umbra/config.toml` and turns the server on or off in this session too. Off adds the name
to `mcp.disabled` and takes it out of `mcp.only`. On takes the name out of `mcp.disabled` and, when
`mcp.only` is not empty, adds it to `mcp.only`. When the project's `.umbra/config.toml` still turns
the server off, the row says `off in the project file`.

When the model calls a tool of a server that is not ready, the result says why: `(it is still
starting)`, `(it failed to start: <first line of the error>)` or `(it is turned off for this
session)`.

### The MCP error box

When at least one server failed, the right end of the status bar shows a red `▲ N MCP error` box
(`▲ 2 MCP errors` for two). A click on the box, or Enter or Space when it has focus, opens a list
above the status bar with each failed server, its full error and its log file. The same action
closes the list. Esc on the input line closes it too. The fullscreen view shows a failed server
there and in the panel. It does not add a warning line to the transcript.

## The umbra mcp commands

| Command | What it does |
|---|---|
| `umbra mcp` | Lists the servers Umbra found, each with `on` or `off`, its file and its transport. Environment values and header values are never printed. |
| `umbra mcp --connect` | Starts every server that is on, prints `connected` or `FAILED` for each with the first line of the error, then lists the tools. |
| `umbra mcp --json` | Prints the list as JSON. With `--connect`, prints the connected servers, the failures and the tools. |
| `umbra mcp disable <name>` | Turns a server off for every session by changing `~/.umbra/config.toml`. |
| `umbra mcp enable <name>` | Turns a server on for every session. |
| `umbra session mcp on <name>`, `umbra session mcp off <name>` | Turns a server on or off in a running session only. `enable` and `disable` also work in place of `on` and `off`. |

`umbra mcp enable` and `umbra mcp disable` take `--project` to change the project's
`.umbra/config.toml` instead, and `--cwd <folder>` to name the project. They print where they wrote and
remind you that a running session keeps its servers:

```text
$ umbra mcp disable wiki
wiki off for every session in /home/you/.umbra/config.toml
A running session keeps its servers. `umbra session mcp off wiki` changes a running session.
```

After that, `umbra mcp` shows `off` for `wiki`. When a project file still turns the server off,
`umbra mcp enable` prints a note that says so.

Every command that starts a run takes these options:

| Option | Meaning |
|---|---|
| `--no-mcp` | Do not start any MCP server |
| `--mcp a,b` | Start only the servers named `a` and `b` (sets `mcp.only` for the run) |
| `--no-source <name>` | Ignore the MCP files of one tool |

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `mcp.enabled` | `true` | Turns all MCP servers off when `false` |
| `mcp.only` | empty | When it holds names, only those servers start |
| `mcp.disabled` | empty | Servers that never start |
| `mcp.startup_timeout_seconds` | `30` | How long a server has to answer at the start |
| `mcp.call_timeout_seconds` | `120` | How long a tool call may take |
| `mcp.defer_tools` | `auto` | Whether the tool definitions are sent in full. See [Deferred tools](#deferred-tools). Values are `auto`, `always` and `never`. |
| `mcp.defer_ratio` | `0.1` | The share of the context window the tool definitions may take before `auto` defers them |

`[mcp_servers.<name>]` holds the servers defined in Umbra's own config. [Configuration](configuration.md)
explains how config files are combined.

## Formats Umbra reads

| Tool | Where the servers are | Shape |
|---|---|---|
| Claude Code, Claude Desktop, Cursor, Gemini CLI, Umbra's `mcp.json` | `mcpServers` | `{"name": {"command", "args", "env"}}` or `{"type": "http", "url", "headers"}` |
| Claude Code local scope | `~/.claude.json`, then `projects["/abs/path"].mcpServers` | the same |
| VS Code | `servers` | the same, with `type` |
| Codex | `[mcp_servers.<name>]` in TOML | `command`, `args`, `env`, `env_vars`, `cwd`, `url`, `http_headers`, `env_http_headers`, `bearer_token_env_var`, `enabled` |
| opencode | `mcp` (older layout) or `mcp.servers` (newer layout) | `{"type": "local", "command": ["program", "arg"], "environment"}` or `{"type": "remote", "url", "headers"}` |
| Umbra's config | `[mcp_servers.<name>]` | the Claude Code shape, in TOML |

Every JSON file may hold `//` and `/* */` comments, including `.mcp.json`. An entry for a program
can also set `cwd`, the folder the server runs in. When `cwd` is missing, the server runs in Umbra's
working folder.

How the transport is chosen:

| The entry has | Transport |
|---|---|
| `command` | stdio |
| `httpUrl` (Gemini) | Streamable HTTP |
| `url` with `type = "sse"`, or a Gemini `url` | the older HTTP+SSE transport |
| `url` with any other type | Streamable HTTP |

### Variables in config values

Variables are expanded in `command`, `args`, `cwd`, the values of `env` and `environment`, `url`,
`httpUrl` and the values of `headers`, in every syntax the other tools use:

| Syntax | Used by | Becomes |
|---|---|---|
| `${VAR}` | Claude Code, Cursor, Gemini | the variable, or empty |
| `${VAR:-default}` | Claude Code | the variable, or `default` |
| `${env:VAR}` | Cursor, VS Code | the variable |
| `{env:VAR}` | opencode | the variable |
| `${workspaceFolder}`, `${CLAUDE_PROJECT_DIR}` | VS Code, Cursor, Claude Code | the project root |
| `${userHome}` | Cursor | the home folder |

Variables are not expanded in key names, in the names listed in Codex's `env_vars`, or in the variable
names in `env_http_headers`. Gemini's bare `$VAR` and `%VAR%` forms and VS Code's `${input:...}`
prompts are not supported.

## Transports

| Transport | How Umbra uses it |
|---|---|
| stdio | Starts the program and sends one JSON message per line. On Windows, a program that is a `.cmd` or `.bat` file (such as `npx`) runs through `cmd /c`. The server's stderr goes to `~/.umbra/logs/mcp/<name>.log`. When the run ends, Umbra waits half a second for the server to exit, then stops it. |
| Streamable HTTP | Each message is a POST with `Accept: application/json, text/event-stream`. Replies can be JSON or an event stream. Umbra keeps the `Mcp-Session-Id` the server hands out, sends `MCP-Protocol-Version` after the handshake, and sends a DELETE at the end. |
| HTTP+SSE (older) | Opens the event stream with GET, waits for the `endpoint` event, then POSTs messages to that endpoint and reads replies from the stream. |

## What the model sees

### Tool names and results

The model sees each tool as `mcp__<server>__<tool>`, the convention Claude Code uses. Any character
other than letters, digits, `_` and `-` becomes `_`, and the name is cut to 64 characters. In text
mode the model writes:

````text
```umbra_mcp
{"tool": "mcp__files__read_file", "arguments": {"path": "README.md"}}
```
````

A result's text items are joined into the output the model sees. Other items are shown this way:

| Item in the result | What the model sees |
|---|---|
| `text` | The text |
| `image` | The image itself, scaled down like any other image, and the text `[N image(s) attached to this result]`. An image that cannot be read gets a note in the text. |
| `audio` | Its type and size |
| `resource_link` | `[resource link: <name> <uri>]` |
| `resource` | Its text, or `[resource: <uri>]` when it has none |
| A result with no content and a `structuredContent` field | That JSON |

A result with `isError: true` is shown with return code 1, so the model knows the call failed and
can try again. The text a server sends in `instructions` during the handshake is added to the
system prompt.

### Modes and MCP tools

In confirm mode, every MCP tool call asks for approval. `whitelist_actions` matches shell commands
only, so it never approves an MCP call. In yolo mode an MCP call runs at once. In refuse mode it is
refused. [Modes](modes.md) explains the three modes.

### Deferred tools

A server can offer many tools, and the definition of each tool costs tokens in every request. When the
definitions would take too much of the context window, Umbra sends the model only the tool names
and one extra tool named `tool_search`.

`mcp.defer_tools` decides when. `auto`, the default, defers the tools when their definitions would take
more than `mcp.defer_ratio` of the context window, which is 10 percent by default. `always` always
defers them, and `never` sends every definition in full.

When tools are deferred:

1. The system prompt lists the tool names in a `<deferred_tools>` block.
2. The model calls `tool_search` with `select:<name>,<name>` to load tools by their names, or with
   keywords to find tools whose name or description contains every keyword. A keyword search loads
   at most five tools, or the number in `max_results`, from 1 to 50.
3. `tool_search` answers with each loaded tool's description and argument schema. Umbra sends the
   loaded tools with every later request.
4. A tool the model calls without loading it first is loaded when the call runs.

A resumed session loads again the tools its earlier searches found.

## Limits and failures

| Situation | What happens |
|---|---|
| A server does not start or does not answer within 30 seconds | It is marked as failed, and the run goes on without it. In a terminal the header and the error box show it. With no terminal it is listed on stderr. A stdio server that missed the limit is stopped, so no process is left behind. `mcp.startup_timeout_seconds` changes the limit. |
| A tool call takes more than 120 seconds | The model sees an error. On stdio Umbra also sends `notifications/cancelled`. `mcp.call_timeout_seconds` changes the limit. |
| The server sends a request to Umbra | `ping` gets an empty result. Anything else gets "method not found", because Umbra offers no client features such as sampling. |
| The server prints text before a message on the same line | The message is still read. |
| You press Ctrl+C during a call to a stdio server | Umbra stops waiting, sends `notifications/cancelled` with the reason `interrupted by the user`, and shows the comment prompt. The server keeps running for the rest of the run, because it was started in its own process group and never receives the key press. A call to an HTTP server is not stopped. Umbra shows the prompt once the server answers or reaches its timeout. |

## Logs

Umbra writes the stderr of each stdio server to `~/.umbra/logs/mcp/<name>.log`. Any character in
the server name other than letters, digits, `_` and `-` becomes `_` in the file name. Open the panel,
select a failed server and press Enter to see its error and the path of its log. An HTTP server has
no log file, so its error text is the only record.

## Not supported

OAuth sign in for remote servers, resources, prompts, sampling, elicitation, roots, and
`notifications/tools/list_changed`. The tool list is read once at the start of a run.

## Protocol reference

This section describes the messages between Umbra and a server. You do not need it to use a server.

```mermaid
sequenceDiagram
    participant U as Umbra
    participant S as MCP server
    U->>S: start the process, or open the URL
    U->>S: initialize (protocol 2025-11-25)
    alt the server answers
        S-->>U: protocol version, capabilities, instructions
        U->>S: notifications/initialized
    else the server refuses initialize
        Note over U,S: 2026-07-28 server: no handshake,<br/>metadata in every request
        U->>S: server/discover
    end
    U->>S: tools/list (every page)
    S-->>U: tools
    Note over U: tools are offered to the model as mcp__server__tool
    U->>S: tools/call when the model asks
    S-->>U: content, isError
```

### Protocol versions

There are two kinds of MCP server today.

- **2025-11-25 and earlier**, which is almost every server in use: the client sends `initialize`, then
  `notifications/initialized`, then normal requests.
- **2026-07-28**: there is no handshake. Every request carries
  `_meta.io.modelcontextprotocol/protocolVersion`, `clientInfo` and `clientCapabilities`, and HTTP
  requests also carry `Mcp-Method` and `Mcp-Name` headers.

Umbra sends `initialize` first. If the server answers with a JSON-RPC error, Umbra treats it as a
2026-07-28 server from then on and adds the metadata to every request.
