# Repository and building

This page lists what is in the repository, how to build Umbra, and how to run each set of tests.
It is for someone who wants to change Umbra. [Architecture](architecture.md) explains how the code
works.

## What is where

```text
src/
  main.rs, cli.rs        the command line
  models/                plain data: messages, actions, config, context, trajectory, the settings schema
  repositories/          reading and writing files: config, instructions, skills,
                         commands, MCP config, sessions, trajectories
  services/              the agent loop, model providers, environments, MCP client,
                         prompt templates, compaction, sessions, the setup wizard,
                         umbra config and umbra session, updates, hooks (services/hooks/)
  services/acp/          the ACP server: JSON-RPC, sessions, session updates
  templates/             the Jinja prompt templates
  ui/                    the fullscreen view: blocks, frame, markdown, math, Mermaid
                         diagrams, syntax colors, header, overlays, selection
  utils/                 paths, frontmatter, variable expansion, HTTP, terminal output,
                         the status bar, the banner, the clipboard
tests/                   integration tests that run the real binary
tests/golden/hooks/      the requests a session with no hooks sends, recorded on Linux, macOS and Windows
docs/                    the reference pages, indexed in docs/README.md
evals/                   the eval suite that compares Umbra with pi on graded tasks
tasks/                   the design documents
packaging/               the release script, the Homebrew formula and the ACP registry entry
install.sh, install.ps1  the install scripts
.github/workflows/       tests on every push, release builds on every tag
```

The code follows a layered layout. Each layer only calls the layers below it: the command line and
the fullscreen view call services, services call repositories, and both use models and utils.

## Building

Umbra needs Rust 1.85 or newer.

```bash
cargo build --release          # target/release/umbra
cargo install --path .         # puts umbra in ~/.cargo/bin
```

A copy in `~/.cargo/bin` comes before the installed release on most `PATH`s. Run
`umbra --version` after a `cargo install` to check which one runs.

## Tests

```bash
cargo test
```

The integration tests in `tests/` run the real binary with a fake home folder
(`UMBRA_HOME_OVERRIDE`) and the replay provider, so they never read your configuration or call a
model.

| File | What it checks |
|---|---|
| `tests/agent_loop.rs` | The commands the loop ran against scripted replies, how it ended, and the trajectory it wrote |
| `tests/discovery.rs` | A fake home folder and project in the layouts Claude Code, Codex, opencode and Cursor use, and the instruction files, skills, commands and MCP servers Umbra finds there |
| `tests/mcp.rs` | The handshake, tool listing and tool calls against a fake stdio MCP server, in both protocol versions |
| `tests/compaction.rs` | What the model was sent before and after each compaction, with a small context window |
| `tests/anthropic_stream.rs` | The Anthropic provider against a scripted Messages server on a local port: streamed replies with thinking and several tool calls, an `error` event and a cut stream, a reply cut at `max_tokens`, `stream = false`, `max_tokens`, the cache breakpoints, the thinking token count beta, and the wording of a run nobody can answer |
| `tests/sessions.rs` | `--resume`, `--continue`, `--fork`, `umbra sessions`, and repairing a history that stopped in the middle of a step |
| `tests/images.rs` | `--image`, image paths typed in a task, scaling, refusing files that are not images, and what each action format sends |
| `tests/interrupt.rs` | Ctrl+C sent to the real binary in its own process group |
| `tests/fullscreen.rs` | The fullscreen view read from its frames: the header, replies, command groups, MCP start, the status bar, commands, pickers, selection and copy |
| `tests/status_bar.rs`, `tests/terminal_output.rs` | The status bar through a pipe, and the banner, replies and one line notes of the inline view |
| `tests/acp.rs` | `umbra acp` driven the way an editor drives it, with every stdout line checked as JSON-RPC |
| `tests/cli.rs` | `umbra config`, `umbra mcp enable` and `disable`, `umbra models` and `umbra session` |
| `tests/update.rs` | `umbra update` and the fullscreen update prompt against a fake release on 127.0.0.1. Unix only |
| `tests/hooks.rs` | The real binary with small Node hook programs and a scripted model: a session with no hooks sends the same requests as an Umbra without hooks (compared with the files in `tests/golden/hooks/`), a `pre_tool_use` deny stops only the matching call, `post_tool_use` and `stop` feedback, an `edit` hook that also runs after a command that wrote a file, the limit on stop blocks, project hooks that do not run without approval, `--no-hooks`, a hook that rewrites a file the call wrote, a hook that runs past its timeout and is stopped, and a project hook in the terminal that runs only after the person answers yes |
| `tests/telemetry.rs` | The usage statistics against a collector on 127.0.0.1: every request checked against `docs/telemetry-contract-v2.json`, `app_crash` on the start after a panic, `errors` and `feature_error` for a failed edit and a command past its timeout, nothing sent when telemetry is off, `CI` is set, the evals run it or cargo started it, and the first run notice |
| `tests/documentation.rs` | Every page in `docs/` is in the index, every relative link works, and no page uses a phrase [the writing style](writing-style.md) bans |

Two more sets are left out of a plain `cargo test` and run with `--ignored`:

```bash
cargo test --test live_local -- --ignored --test-threads 1       # against the model on localhost:8080
cargo test --test console_windows -- --ignored --test-threads 1  # a real Ctrl+C in a console window
```

`UMBRA_LIVE_MODEL` picks the model for the live tests, and `UMBRA_LIVE_EVIDENCE=<folder>` keeps
their trajectories.

`packaging/telemetry-validate.mjs` has the built binary send one request for each usage statistics
event to a collector on 127.0.0.1, then posts each request to GA4's validation endpoint
(`https://www.google-analytics.com/debug/mp/collect`), which checks a request and stores nothing. It
exits 1 when GA4 reports a validation message or an event is missing. It needs the network, so
`cargo test` does not run it:

```bash
node packaging/telemetry-validate.mjs target/debug/umbra
```

GitHub Actions runs `cargo build --locked` and `cargo test --locked` on Linux, macOS and Windows for
every push to `main` and every pull request.

## The eval suite

`evals/` gives Umbra and pi the same graded tasks and compares the results. `evals/README.md` says
how to run it, and [the eval status](../evals/STATUS.md) has the current numbers.

### The hooks evals

The hooks have their own evals under `evals/hooks/`. They run Umbra, Claude Code and pi through the
same scenarios, so the hook behavior of the three can be compared.

| Command | What it does |
|---|---|
| `node evals/run.mjs conformance [--agents umbra,claudecode,pi] [--group g] [--scenario id]` | Runs each scenario in `evals/hooks/conformance/` on each agent and writes `report.md` and `report.json`. A scenario is a `scenario.json` file in a folder named for its group, such as `block`, `stop`, `trust` or `platform` |
| `node evals/run.mjs hookbench [--agents ...] [--arms ...] [--reps 5]` | Times a scripted session of 50 bash calls with different hook setups, using the no op hook programs in `evals/hooks/bench/`, and reports the time the hooks add |

`evals/hooks/adapters/` holds one adapter for each agent. An adapter writes that agent's hook
configuration and starts the agent.

The `hooks` category of the main eval suite, in `evals/tasks/hooks/`, has 24 tasks graded by hidden
tests. Each task has a `hooks.json` file with the hooks a team would set up for that project, and
the hook programs in the task's `workspace/.hooks/` folder. The task prompt never mentions the
hooks. The runner removes the `.hooks/` folder from the workspace in both arms, so the agent cannot
read the hook programs. `--hooks on` copies them to a `hooks` folder next to the workspace and gives
the agent the hooks, which run the programs from there. `--hooks off` turns the hooks off, with
`--no-hooks` for Umbra and `disableAllHooks` for Claude Code. pi gets the hooks through the
benchmark's extension. The tasks are in six groups:

| Group | What the hooks do |
|---|---|
| A | A `post_tool_use` hook runs a lint, type, schema or data check after an edit to the checked paths or after a shell command, and returns the errors |
| B | A `stop` hook runs the visible tests and sends the agent back while they fail |
| C | A `pre_tool_use` hook denies the way the project's README documents, and its reason states the allowed way |
| D | A `session_start` or `user_prompt_submit` hook adds facts the task needs. Two tasks force a compaction and use `post_compact` |
| E | A `pre_tool_use` hook replaces a command with a wrapped form |
| F | A `post_tool_use` hook reformats the changed file |

`node evals/run.mjs run --category hooks --hooks off` and `--hooks on` give the two arms of the
comparison, and `node evals/run.mjs report` scores them as for any other category.

## Releasing

[Releasing](releasing.md) explains how a tag becomes a GitHub release, a Homebrew formula and an
entry in the ACP registry.
