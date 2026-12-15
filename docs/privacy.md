# Usage statistics and privacy

Umbra sends anonymous usage statistics to Google Analytics, so the people who build Umbra can see
which commands and tools are used and which of them fail. This page lists everything that is sent,
what is never sent, where the statistics go, and how to turn them off.

The statistics are on by default. The first time they are on, Umbra prints one line about them on
standard error.

## Turning it off

Set `telemetry.enabled` to `false`. Three ways write the same setting:

| How | Where it is saved |
|---|---|
| `umbra config set telemetry.enabled false` | The config file |
| `telemetry.enabled = false` under `[telemetry]` in `~/.umbra/config.toml` | The config file |
| **Usage statistics** in the Display section of the configuration modal (`/config`) | The config file |

`UMBRA_TELEMETRY=off` turns the statistics off for every run that has the variable set, and
overrides the setting. [Configuration](configuration.md) explains the config files.

These rules decide what a run does. Umbra applies the first one that fits:

1. `CI` is set to anything but an empty value, `0` or `false`, or `UMBRA_EVAL` is set (Umbra's own
   eval harness sets it). Nothing is sent, whatever else is set.
2. `UMBRA_TELEMETRY` is `off`, `0`, `false` or `no`. Nothing is sent.
3. `UMBRA_TELEMETRY` is `debug`. The statistics are sent in debug mode, described below.
4. `UMBRA_TELEMETRY` is `on`, `1`, `true` or `yes`. The statistics are sent, even when
   `telemetry.enabled` is `false`.
5. `UMBRA_TELEMETRY` is empty or has any other value. Nothing is sent when cargo started the
   process (`CARGO_MANIFEST_DIR` or `CARGO` is set, as in `cargo test` or `cargo run`) or when
   `telemetry.enabled` is `false`. Otherwise the statistics are sent.

The setting is read from the config files of the folder Umbra starts in. A config file that does
not load sends nothing.

## What is sent

A request carries these fields, in the form of Google Analytics' Measurement Protocol:

| Field | Value |
|---|---|
| `client_id` | A random 32 character id that Umbra makes on the first run and keeps in `~/.umbra/telemetry/id.txt`. It is made from the time, the process id and a memory address. It names no account, machine or person |
| `timestamp_micros` | When the events happened |
| `user_properties.app_version` | The Umbra version |
| `user_properties.os` | `windows`, `macos` or `linux` |
| `user_properties.arch` | `x86_64` or `aarch64` |
| `events` | At most 25 events in one request |

Every event carries `app` (`umbra`), `platform` (the same value as `os`), `format` (`cli`) and
`schema` (`2`), and two fields Google Analytics uses for sessions: `session_id`, which is the time
this run started in Unix seconds, and `engagement_time_msec`. In debug mode every event also carries
`debug_mode`.

These are the events:

| Event | When | Fields of its own |
|---|---|---|
| `app_open` | Umbra starts | `launch` is `interactive` when standard input is a terminal and the command is not `umbra acp`, and `headless` otherwise, including a run with piped input. `install_age` is `d0`, `d1_6`, `d7_29` or `d30_plus`, the days since `id.txt` was made |
| `feature` | Umbra ends, and every 20 minutes in a long run | One event for each feature used: `category`, `feature`, `uses` (how many times) and `errors` (how many of those failed) |
| `feature_error` | With `feature`, for each feature and kind that failed | `category`, `feature`, `kind` and `uses`. `kind` is `io`, `timeout`, `invalid_input`, `network` or `internal` |
| `app_crash` | The next start after Umbra crashed | `uses` (always 1), and `last_feature`, `last_category` and `last_panel` (the `launch` value of the crashed run) when the crashed run recorded them |
| `app_close` | Umbra ends | `engagement_time_msec`, the milliseconds the run took |

The statistics are counts. Umbra adds up the uses while it runs and sends them when it ends, so a
run sends a number for each feature and no list of what happened in what order.

### Features

The `feature` field comes from fixed lists in Umbra's code. A name the person typed is never sent.

| Category | Features |
|---|---|
| `command` | The subcommand: `run`, `skills`, `instructions`, `commands`, `mcp`, `config`, `models`, `session`, `update`, `prompt`, `sessions`, `resume`, `export`, `acp`, `setup`, `memory` or `hooks`. A typed slash command: `/config`, `/model`, `/mcp`, `/mode`, `/clear`, `/compact`, `/resume`, `/skills`, `/update`, `/remember`, `/forget`, `/hooks`, `/help` or `/quit`. `/exit` is sent as `/quit`. Every custom slash command is sent as `/custom`, and every skill as `/skill` |
| `tool` | `bash`, `edit`, `tool_search`, `recall`, `remember` or `task`, and `mcp` for every tool of an MCP server |
| `provider_kind` | One use for each model request: `local` when the model server runs on this machine or the provider is the replay provider, and `remote` otherwise |

The slash command `/effort` is not in the list of command names, so a typed `/effort` is sent as
`/custom`, the same as a custom command. The other built in commands are in the list.

### What counts as an error

- A model request is an error when the provider returns an error. The `kind` is `invalid_input` when
  the request was longer than the context window, and `network` for every other error. A request
  that the person interrupted is not an error.
- A tool use is an error when Umbra could not give the model a result. The `kind` is `timeout` when
  the command timed out, `io` when it could not start, `network` when an MCP call or an MCP server
  failed, `invalid_input` when the workspace guard refused a path or a built in tool (`edit`,
  `tool_search`, `recall`, `remember` or `task`) failed, and `internal` for the rest.
- A command that ran and exited with a code other than 0 is not an error, and neither is a use the
  person interrupted with Ctrl+C.

The error text is read to choose the `kind` and is never sent.

## What is never sent

Umbra never sends a prompt, a reply, a command, code, a file name, a path, a project or folder
name, a session title, the name of a custom command, skill, MCP server or MCP tool, a model name,
an error message, or a credential.

## Where the statistics go

Umbra posts the requests over HTTPS to `https://www.google-analytics.com/mp/collect`, with the
measurement id and the API secret of Umbra's own Google Analytics stream in the address. The secret
can only send events to that stream and reads nothing. Each request has a 5 second limit.

Umbra posts what it has counted when it ends, and waits at most 2 seconds for the closing request.
A worker thread posts the opening events and anything an earlier run left behind. A request that
could not be posted stays in a spool file in `~/.umbra/telemetry/`, and the next start posts it.
Google Analytics refuses a request older than 72 hours, so Umbra drops those.

`UMBRA_TELEMETRY_URL` replaces the address. The tests use it to post to a server on the same machine.

## The contract file

The events follow telemetry contract v2, and [`telemetry-contract-v2.json`](telemetry-contract-v2.json)
is Umbra's copy of it. The contract covers several products. It names the apps `chordical-daw`,
`chordical-synthesizer`, `chordical-pitch-perfectionist`, `chordical-sheet-music`, `unluminous`,
`termoil` and `umbra`, and events and fields that only some of them send, such as `panel_time`,
`tab_time`, `app_heartbeat`, `host` and the error kinds `plugin_load` and `render`. Umbra sends only
the Umbra parts, which are the events, fields and values in the tables above. A test in
`tests/telemetry.rs` checks every request the binary posts against the file.

## Files

The statistics keep their files in `~/.umbra/telemetry/`. [Files Umbra keeps](files.md) lists every
other file Umbra writes.

| File | What it holds |
|---|---|
| `id.txt` | The random client id |
| `breadcrumb.txt` | The last feature that started, its category and the `launch` value, for `app_crash`. Umbra writes it at most once a second |
| `crash.txt` | Present after a crash, until the next start reports it |
| `spool-<process id>-<number>.jsonl` | Requests that have not been posted yet, one a line |
| `sending-<process id>-<name>` | A spool file that a run claimed and is posting. A run that stopped while posting leaves it, and a later start takes it over after 10 minutes |
| `sent.jsonl` | With `UMBRA_TELEMETRY=debug`, a copy of every request posted |

A run takes a spool file by renaming it, so two runs never post the same file. A run leaves another
run's new spool file alone for 30 seconds, so the run that wrote it posts it first. Deleting the
folder makes a new client id on the next run.

## Debug mode

`UMBRA_TELEMETRY=debug` sends the statistics with Google Analytics' `debug_mode` flag, keeps a copy
of every request in `~/.umbra/telemetry/sent.jsonl`, and prints one line on standard error for each
request. This is `umbra models` on a first run:

```text
$ UMBRA_TELEMETRY=debug umbra models > /dev/null
umbra: Umbra sends anonymous usage statistics (which commands and tools are used, and their errors; never prompts, code, paths or file names). Turn them off with telemetry.enabled = false in ~/.umbra/config.toml or UMBRA_TELEMETRY=off.
umbra telemetry: posted 395 bytes
umbra telemetry: posted 574 bytes
```

The second request of a run that used the bash tool, copied from `sent.jsonl` of a real run (the
`client_id` is the one that run made):

```json
{"client_id":"aa4c16ee49109e7cd0eb02ab6a223bfa","events":[{"name":"app_close","params":{"app":"umbra","debug_mode":1,"engagement_time_msec":117,"format":"cli","platform":"windows","schema":2,"session_id":"1796594385"}},{"name":"feature","params":{"app":"umbra","category":"command","debug_mode":1,"engagement_time_msec":1,"errors":0,"feature":"run","format":"cli","platform":"windows","schema":2,"session_id":"1796594385","uses":1}},{"name":"feature","params":{"app":"umbra","category":"tool","debug_mode":1,"engagement_time_msec":1,"errors":0,"feature":"bash","format":"cli","platform":"windows","schema":2,"session_id":"1796594385","uses":1}},{"name":"feature","params":{"app":"umbra","category":"provider_kind","debug_mode":1,"engagement_time_msec":1,"errors":0,"feature":"local","format":"cli","platform":"windows","schema":2,"session_id":"1796594385","uses":2}}],"timestamp_micros":1796594386005919,"user_properties":{"app_version":{"value":"1.3.0"},"arch":{"value":"x86_64"},"os":{"value":"windows"}}}
```
