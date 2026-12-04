# Usage statistics and privacy

Umbra sends anonymous usage statistics to Google Analytics, so the people who build Umbra can see
which commands and tools are used and which of them fail. This page lists everything that is sent,
what is never sent, and how to turn it off.

The statistics are on by default. The first time they are on, Umbra prints one line about them on
standard error.

## Turning it off

Any one of these turns the statistics off:

| How | Scope |
|---|---|
| `telemetry.enabled = false` in `~/.umbra/config.toml` | Every run, until it is turned back on |
| **Usage statistics** in the Display section of the configuration modal (`/config`) | The same setting, saved to the config file |
| `umbra config set telemetry.enabled false` | The same setting, from the command line |
| `UMBRA_TELEMETRY=off` | Every run started with that variable |

Umbra also sends nothing when the `CI` environment variable is set, when it runs under its own eval
harness, or when cargo started it. `UMBRA_TELEMETRY=on` turns the statistics on for a run that cargo
started or whose config turns them off. `CI` and the eval harness are never overridden.

## What is sent

Each request carries a random client id, which Umbra makes on the first run and keeps in
`~/.umbra/telemetry/id.txt`. It is not tied to an account, a machine or a person. Each request also
carries the Umbra version, the operating system (`windows`, `macos` or `linux`) and the processor
architecture.

Every event carries `app` (`umbra`), `platform` (the operating system), `format` (`cli`) and
`schema` (`2`). The events are:

| Event | When | What it holds |
|---|---|---|
| `app_open` | Umbra starts | `launch`: `interactive` when a person is at a terminal, `headless` for a script or an editor. `install_age`: `d0`, `d1_6`, `d7_29` or `d30_plus`, the days since the client id was made |
| `feature` | Umbra ends, and every 20 minutes in a long session | `category`, `feature`, `uses`, and `errors`, the number of those uses that failed |
| `feature_error` | With `feature`, for a feature that failed | `category`, `feature`, `kind` (`io`, `timeout`, `invalid_input`, `network` or `internal`) and `uses` |
| `app_crash` | The start after Umbra crashed | The last feature that started before the crash, its category, and `last_panel`, the `launch` value of that run |
| `app_close` | Umbra ends | How long the run took |

The features come from fixed lists in Umbra's code:

| Category | Features |
|---|---|
| `command` | The subcommand (`run`, `models`, `acp`, `config` and the others), and the slash commands `/config`, `/model`, `/mcp`, `/mode`, `/clear`, `/compact`, `/resume`, `/skills`, `/update`, `/remember`, `/forget`, `/hooks`, `/help` and `/quit`. Every custom slash command is sent as `/custom`, every skill as `/skill` |
| `tool` | `bash`, `edit`, `tool_search`, `recall`, `remember`, and `mcp` for every tool of an MCP server |
| `provider_kind` | One use for each model request: `local` when the model server runs on this machine, `remote` otherwise |

A tool use counts as an error when Umbra could not give the model a result: the command timed out
or could not start, the edit tool could not apply the change, the workspace guard refused a path,
or the MCP server failed. A command that ran and exited with a code other than 0 is not an error,
and neither is a use the person interrupted with Ctrl+C.

## What is never sent

Umbra never sends a prompt, a reply, a command, code, a file name, a path, a project or folder
name, a session title, the name of a custom command, skill, MCP server or MCP tool, a model name,
an error message, or a credential.

## Files

The statistics keep their files in `~/.umbra/telemetry/`:

| File | What it holds |
|---|---|
| `id.txt` | The random client id |
| `breadcrumb.txt` | The last feature that started, for `app_crash` |
| `crash.txt` | Present after a crash, until the next start reports it |
| `spool-*.jsonl` | Requests that could not be sent yet. The next start sends them. Requests older than 72 hours are dropped |
| `sent.jsonl` | With `UMBRA_TELEMETRY=debug`, a copy of every request sent |

Deleting the folder makes a new client id on the next run.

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

The events follow telemetry contract v2, whose copy is
[`telemetry-contract-v2.json`](telemetry-contract-v2.json).
