# Repository and building

This page lists every folder in the repository, how to build Umbra, and what each test file checks.
It is for someone who wants to change Umbra. [Architecture](architecture.md) explains how the code
is arranged and where each feature lives.

## What is where

```text
src/
  main.rs, cli.rs        the command line
  models/                plain data
  repositories/          reading and writing files
  services/              the agent loop and everything it calls
  templates/             the Jinja prompt templates
  ui/                    the fullscreen view
  utils/                 small helpers
tests/                   integration tests that run the real binary
docs/                    the reference pages, indexed in docs/README.md
evals/                   the eval suite
tasks/                   the design documents
packaging/               the release script, the Homebrew formula and the ACP registry entry
install.sh, install.ps1  the install scripts
.github/workflows/       tests on every push, release builds on every tag
CLAUDE.md, AGENTS.md     the instructions for an agent that changes this repository
```

The code follows a layered layout. Each layer only calls the layers below it: the command line and
the fullscreen view call services, services call repositories, and all of them use models and utils.

### The folders under `src/`

| Folder | What it holds |
|---|---|
| `src/models/` | Plain data with no behavior: messages, actions, the configuration, the settings schema, the context Umbra loads, the effort table, images, hooks, memory records, the session index entry, the compaction record, the trajectory, the telemetry values, the model catalog and what a provider returns. |
| `src/repositories/` | Everything that reads or writes files: config, instruction files, skills, commands, MCP config, hooks, the session journal and its codec, session index files, trajectories, the memory store and the telemetry files. |
| `src/services/` | The agent loop and its helpers. The files directly in this folder are listed in [Architecture](architecture.md). The subfolders are below. |
| `src/templates/` | The Jinja templates that make every message Umbra writes to the model. |
| `src/ui/` | The fullscreen view. The subfolders are below. |
| `src/utils/` | Paths, frontmatter, variable expansion, HTTP, key decoding, the screen and terminal mode, the status bar, the banner, the clipboard, token counts, Ctrl+C, starting child processes, dates and text with ANSI codes. |

### The subfolders of `src/services/`

| Folder | What it holds |
|---|---|
| `src/services/acp/` | The ACP server for editors: JSON-RPC on stdin and stdout, one thread for each session, content conversion and session updates. |
| `src/services/environment/` | Where commands run: `local.rs` for the local shell and `docker.rs` for a Docker container. |
| `src/services/hooks/` | The hook runner: loading and trusting hooks, matching, starting a hook process, reading its answer, and `umbra hooks`. |
| `src/services/mcp/` | The MCP client: the handshake and tool calls, the stdio transport, the two HTTP transports and the JSON-RPC plumbing they share. |
| `src/services/memory/` | Memory between sessions: indexing, recall, notes, the memory block, the extract step, the rule check, the secret filter and `umbra memory`. |
| `src/services/providers/` | The model providers: Anthropic and its stream joiner, OpenAI compatible servers, the replay provider, credentials, effort and pricing. |
| `src/services/telemetry/` | The anonymous usage statistics: whether to send, the request bodies, the fixed feature lists and the sender with its spool. |

### The subfolders of `src/ui/`

| Folder | What it holds |
|---|---|
| `src/ui/mermaid/` | The Mermaid diagram drawing: flowcharts, sequence diagrams, pie charts and the character grid they draw on. |
| `src/ui/overlay/` | The things drawn over the transcript that take the keyboard: the pickers, the MCP panel, the configuration modal and the update prompt. |

The files directly in `src/ui/` are the transcript, the frame, the header, markdown, math, syntax
colors, selection and the view state.

## Building

Umbra needs Rust 1.88 or newer.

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
model. Most source files in `src/` also carry unit tests in a `#[cfg(test)]` module, and
`cargo test` runs those as well.

| File | What it checks |
|---|---|
| `tests/agent_loop.rs` | The commands the loop ran against scripted replies, how it ended, and the trajectory it wrote |
| `tests/discovery.rs` | A fake home folder and project in the layouts Claude Code, Codex, opencode and Cursor use, and the instruction files, skills, commands and MCP servers Umbra finds there |
| `tests/mcp.rs` | The handshake, tool listing and tool calls against a fake stdio MCP server, in both protocol versions |
| `tests/compaction.rs` | What the model was sent before and after each compaction, with a small context window |
| `tests/anthropic_stream.rs` | The Anthropic provider against a scripted Messages server on a local port: streamed replies, errors and cut streams, `max_tokens`, `stream = false`, the cache breakpoints and the wording of a run nobody can answer |
| `tests/sessions.rs` | `--resume`, `--continue`, `--fork`, `umbra sessions`, and repairing a history that stopped in the middle of a step |
| `tests/images.rs` | `--image`, image paths typed in a task, scaling, refusing files that are not images, and what each action format sends |
| `tests/interrupt.rs` | Ctrl+C sent to the real binary in its own process group |
| `tests/console_windows.rs` | A real Ctrl+C in a real Windows console. Ignored by default |
| `tests/fullscreen.rs` | The fullscreen view read from its frames: the header, replies, command groups, MCP start, the status bar, commands, pickers, selection and copy |
| `tests/status_bar.rs` | The status bar read through a pipe: how it follows the context, the compaction counts, and no bar without a terminal |
| `tests/terminal_output.rs` | The banner, replies and one line notes of the inline view |
| `tests/acp.rs` | `umbra acp` driven the way an editor drives it, with every stdout line checked as JSON-RPC |
| `tests/cli.rs` | `umbra config`, `umbra mcp enable` and `disable`, `umbra models` and `umbra session` |
| `tests/update.rs` | `umbra update` and the fullscreen update prompt against a fake release on 127.0.0.1. Unix only |
| `tests/hooks.rs` | The real binary with small Node hook programs and a scripted model: no hooks sends the same requests as before hooks existed, a deny stops only the matching call, feedback, the limit on stop blocks, project hooks that need approval, `--no-hooks`, and a hook that runs past its timeout |
| `tests/sub_agents.rs` | The `task` tool with a scripted model that answers the session and its sub agents in turn: what an inherited and a fresh sub agent are sent, the result with its cited lines and a missing place, a long report cut and saved, the read only guard, no sub agent inside a sub agent, the step limit, plan mode, a hook that denies a sub agent's command, confirm mode, and Ctrl+C during a sub agent's command followed by `--continue` |
| `tests/telemetry.rs` | The usage statistics against a collector on 127.0.0.1: every request checked against `docs/telemetry-contract-v2.json`, `app_crash` after a panic, nothing sent when telemetry is off, and the first run notice |
| `tests/effort.rs` | `--effort` and `/effort` reach the request body in the field the model's maker reads |
| `tests/memory_encryption.rs` | The encrypted memory store, what is refused without its key, notes without saved sessions, and the `umbra memory` commands a program uses |
| `tests/memory.rs` | The inject step, the store, `/remember` and `/forget`, the extract step, and that memory off changes nothing |
| `tests/reasoning_budget.rs` | The reasoning budget setting as an OpenAI compatible server receives it |
| `tests/live_local.rs` | End to end runs against a real local model. Ignored by default |
| `tests/documentation.rs` | The documentation rules. [What the documentation test checks](#what-the-documentation-test-checks) lists them |
| `tests/common/mod.rs`, `tests/common/screen.rs` | Helpers the test files share: a throwaway folder, running the binary with a fake home and the replay provider, and reading the trajectory it wrote. `screen.rs` drives the fullscreen view over pipes and reads its frames |

### The golden files

| Folder | What it holds |
|---|---|
| `tests/golden/hooks/` | The requests a session with no hooks sends, recorded on Linux, macOS and Windows. `tests/hooks.rs` compares a run with them |
| `tests/golden/markdown/` | How each kind of markdown is drawn at widths 40 and 80. The unit tests in `src/ui/markdown.rs` read them |
| `tests/golden/mermaid/` | How each kind of Mermaid diagram is drawn at widths 40 and 80. The unit tests in `src/ui/mermaid/mod.rs` read them |

### Tests that are ignored

Two sets are left out of a plain `cargo test` and run with `--ignored`:

```bash
cargo test --test live_local -- --ignored --test-threads 1       # against the model on localhost:8080
cargo test --test console_windows -- --ignored --test-threads 1  # a real Ctrl+C in a console window
```

`UMBRA_LIVE_MODEL` picks the model for the live tests, and `UMBRA_LIVE_EVIDENCE=<folder>` keeps
their trajectories.

### What the documentation test checks

`cargo test --test documentation` runs `tests/documentation.rs` in a few seconds. It checks
`README.md` and every Markdown page in `docs/`.

- Every page in `docs/` except `docs/README.md` is linked from `docs/README.md`.
- Every relative link points at a file that exists, and every `#anchor` matches a heading in the page
  it names.
- No page uses a phrase from `docs/style-rules.txt`.
- No page uses an em dash, an en dash, a spaced hyphen as a dash, or words joined by a hyphen. The
  test allows `mini-swe-agent`, `swe-agent`, `swe-bench`, `json-rpc`, `sha-256`, `utf-8` and words
  in capital letters.

The test skips fenced code blocks, inline code, link targets, HTML, and words that are paths or file
names. A page can turn the checks off for a stretch with `<!-- doc-style: off -->` and back on with
`<!-- doc-style: on -->`. The test does not search for ticket numbers, and it cannot tell whether a
sentence is still true. [Writing style](writing-style.md) explains the rules.

### Replay scripts

A test scripts a model with the replay provider. A replay script is a JSON array. Each entry is the
model's next reply: a string for text mode, or an object with `content` and `tool_calls`.

```json
[
  { "content": "Looking around.", "tool_calls": [{ "name": "bash", "arguments": { "command": "ls" } }] },
  { "content": "Done.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
]
```

```bash
umbra -m replay/script.json -y "anything"
```

An object can also have `"sleep_ms"`, which makes that call wait like a slow model, and Ctrl+C ends
the wait. `{"error": {"status": 400, "body": "prompt is too long"}}` makes the call fail the way a
server would. With `UMBRA_REPLAY_RECORD=<file>` every request is added to the file as one JSON
line, with each message's images listed by type, size and source instead of their data.
`src/services/providers/replay.rs` holds the provider.

### Checking the usage statistics against GA4

`packaging/telemetry-validate.mjs` has the built binary send one request for each usage statistics
event to a collector on 127.0.0.1, then posts each request to GA4's validation endpoint
(`https://www.google-analytics.com/debug/mp/collect`), which checks a request and stores nothing. It
exits 1 when GA4 reports a validation message or an event is missing. It needs the network, so
`cargo test` does not run it:

```bash
node packaging/telemetry-validate.mjs target/debug/umbra
```

### Continuous integration

GitHub Actions runs `cargo build --locked` and `cargo test --locked` on Linux, macOS and Windows for
every push to `main` and every pull request (`.github/workflows/ci.yml`).

## The eval suite

`evals/` gives Umbra, pi and Claude Code the same graded tasks and compares the results. Each task has
a hidden verifier that the agent never sees. The commands in `evals/run.mjs`:

| Command | What it does |
|---|---|
| `run` | Runs the tasks for each agent and writes a result for each cell |
| `report` | Scores a run into `scorecard.md` and `scorecard.json` |
| `selftest` | Checks that every task's verifier fails on the untouched workspace and passes on the reference solution |
| `conformance`, `hookbench` | The hooks evals, described below |
| `profile` | Shows where the reasoning tokens of a run go |
| `expected` | Prints each task's pass rate and its long thinking replies across a pool of runs |
| `proxycheck` | Checks that the measuring proxy streams and records usage |

There are more commands, such as `freeze`, `rescore`, `retrieval` and `longmemeval`.
[evals/README.md](../evals/README.md) lists every command and option, how a cell runs, the measuring
proxy and how to add a task. [evals/STATUS.md](../evals/STATUS.md) has the current numbers and what is
left to do. [evals/LEDGER.md](../evals/LEDGER.md) records each experiment and its run ids.

The folders:

| Folder | What it holds |
|---|---|
| `evals/tasks/` | The graded tasks, in the groups `bugfix`, `compaction`, `create`, `edit-precision`, `hard`, `hooks`, `instructions`, `large-output`, `memory`, `navigate`, `session` and `smoke` |
| `evals/agents/` | One adapter for each agent: `umbra.mjs`, `claudecode.mjs`, `pi.mjs` and `piRpcBranch.mjs` |
| `evals/hooks/` | The hooks evals |
| `evals/results/` | Scorecards of Umbra against Claude Code |
| `evals/baseline/` | Earlier scorecards and the notes written before the hill climbs |
| `evals/src/`, `evals/tests/` | Node code the scorecard shares with Umbra's rules, and its tests |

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

[Releasing](releasing.md) explains how a tag becomes a GitHub release, a Homebrew formula, an ACP
registry entry file and a new version on the Umbra site.
