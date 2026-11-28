# Umbra against Claude Code on Haiku 5.5 (task-3017)

## Goal

Run the eval suite in `evals/` with Umbra and with Claude Code, both driving the same Anthropic
model, `claude-haiku-5-5`, and report which harness does better. The suite today compares Umbra
with pi on the local Qwen server. This ticket adds a second pairing that does not use the local
server at all.

Deliverables:

- The suite can run Umbra and Claude Code against the Anthropic API through the measuring proxy.
- A full run of every default task, both agents, 3 reps.
- A results file, `evals/results/umbra-vs-claude-code-haiku-5-5.md`, and a ticket comment with the
  final scores.

The comparison measures each harness as shipped. Neither agent's prompts or tools are changed.

## How the two agents reach the model

Both agents use the Claude Code login on this machine (Jason's Max subscription). There is no
`ANTHROPIC_API_KEY`.

| | Umbra | Claude Code |
|---|---|---|
| Binary | `umbra` on PATH or `UMBRA_BIN` | `claude` on PATH or `CLAUDE_CODE_BIN` (2.1.332) |
| Model | `-m evalproxy/claude-haiku-5-5`, provider `kind = "anthropic"` | `--model claude-haiku-5-5` |
| Endpoint | provider `base_url` = the proxy | `ANTHROPIC_BASE_URL` = the proxy |
| Credential | `ANTHROPIC_AUTH_TOKEN` = the access token | `CLAUDE_CODE_OAUTH_TOKEN` = the access token |
| Isolation | `UMBRA_HOME_OVERRIDE`, `--no-mcp --no-skills --no-instructions` | `CLAUDE_CONFIG_DIR=<cell>/home`, `--strict-mcp-config` |
| Permissions | `--yolo` | `--dangerously-skip-permissions` |
| Output | trajectory JSON (`umbra export`) | `--output-format stream-json --verbose` on stdout, session JSONL in the config dir |
| Step limit | `--step-limit` plus the runner's kill | the runner's kill |

The access token is read from `~/.claude/.credentials.json` before every phase, so a token that the
outer Claude Code session refreshed during the run is picked up. Neither agent is given the refresh
token, and nothing in the eval refreshes the login, because a refresh replaces the refresh token
that Jason's own Claude Code depends on.

The child environment drops every `CLAUDECODE` and `CLAUDE_CODE_*` variable of the outer session,
so the Claude Code under test does not think it is a child of this session and cannot reach this
session's messaging socket.

`CLAUDE_CONFIG_DIR` points at the cell's own home, so the Claude Code under test reads none of
Jason's global `CLAUDE.md`, hooks, skills, plugins, memory or MCP servers. Correction (task-3026):
Claude Code also reads `.claude/CLAUDE.md` in every folder above its working folder, and the work
folder was under `C:\Users\jason`, so every Claude Code request of task-3017 held
`C:\Users\jason\.claude\CLAUDE.md` as project instructions. The work folder is now outside the
home folder. That matches what Umbra gets with
`--no-instructions --no-skills --no-mcp`. `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`,
`DISABLE_AUTOUPDATER=1` and `DISABLE_TELEMETRY=1` are set.

## The proxy in Anthropic mode

`EVAL_UPSTREAM=anthropic` switches the suite to the Anthropic API:

- The proxy forwards over HTTPS to `api.anthropic.com:443`.
- A chat request is `POST /v1/messages`. `count_tokens` and every other path are forwarded and
  recorded as `other`.
- Sampling is not changed. The temperature, top_p and top_k settings and the `enable_thinking`
  override exist for the local Qwen server only.
- Usage comes from the Messages API. For a stream, `message_start` holds the input numbers and
  `message_delta` the final output tokens and `stop_reason`. For a JSON reply (Umbra's provider does
  not stream), the `usage` object of the body. The record keeps the existing field names:
  - `prompt_tokens` = `input_tokens` + `cache_read_input_tokens` + `cache_creation_input_tokens`
  - `cached_tokens` = `cache_read_input_tokens`
  - `cache_write_tokens` = `cache_creation_input_tokens` (new field)
  - `completion_tokens` = `output_tokens`
  - `reasoning_tokens` = 0, because the API counts thinking inside `output_tokens` and does not
    report it apart
- `stop_reason` maps to the existing `finishReason` values: `max_tokens` to `length`, `tool_use` to
  `tool_calls`, and everything else to `stop`.
- Message hashes are taken with every `cache_control` field removed. Claude Code moves its
  `cache_control` marker to the newest message on each request, and hashing the marker would count
  every request as a compaction.
- The step limit counts only chat requests that offer tools. Claude Code sends side requests
  without tools (titles, quota checks); those are recorded and shown in the report but are not
  agent steps.

The runner does not ping the local server in Anthropic mode, and it takes its own lock file,
`~/.umbra-evals-runner-anthropic.lock`, so this run can go on while a local model eval holds the
other lock. `--parallel N` runs N cells at once in Anthropic mode, because the API has no single
slot. The default run uses 4.

## Context windows

The compaction and some session tasks set a small `contextWindow` (16,384, 32,768 or 65,536) and a
cell fails when any request goes over it.

The smoke test on `records-threshold` (window 32,768) found:

- Claude Code's first request (system prompt and 14 tools) is 35,018 tokens, over the 16k and 32k
  windows before any work. `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768` is accepted, but Claude Code
  compacts at about 67,000 tokens. Its `--autocompact` option refuses values under 100k.
- Umbra's Anthropic provider takes its window from a built in table, so a provider
  `context_window` line is ignored. The top level `compaction.context_window` is honored, and Umbra
  compacts at 80% of it.

Decision (Fable, task-3018): the window rule is off for this pairing, and both agents compact at
about the same prompt size. Claude Code gets `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768`, Umbra gets
`compaction.context_window = 84000` (80% is 67,200), on every task that sets a window. A check on a
16k, a 32k and a 64k task measured Umbra compacting at 61,898 to 67,093 and Claude Code at 65,936 to
68,823. Requests over the task's own window are still counted, and the report lists compactions and
peak prompt tokens per window task, marking an agent that never compacted.

## Scoring

`report <run> --reference-agent claudecode` builds the usual scorecard with Claude Code in the
place pi has in the Umbra against pi report: Claude Code's noise band, the five verdicts, the
category rows and the list of rows where Umbra is behind. The markdown says "Claude Code" where the
pi report says "pi". The report also prints the dollar cost of each agent at the published Haiku 5.5
rates Umbra's pricing table uses ($0.10 input, $0.50 output, $0.01 cache read, $0.125 cache write
per million tokens), from the proxy's usage numbers.

## Plan

1. Proxy: HTTPS upstream, Anthropic request description, SSE and JSON usage readers.
2. Claude Code adapter `evals/agents/claudecode.mjs`: launch, resume (`--resume <id>`), fork
   (`--resume <id> --fork-session`), branch (`--resume <id> --resume-session-at <message id>
   --fork-session`), session file under `<home>/projects/<folder>/<id>.jsonl`, tool counts and
   malformed tool calls from the stream JSON.
3. Umbra adapter: an Anthropic provider table when `EVAL_UPSTREAM=anthropic`.
4. Runner: Anthropic mode, own lock, `--parallel`, the clean child environment.
5. Report: `--reference-agent`, cost lines.
6. Smoke on `smoke/hello` and `smoke/session-flags`, then one task of each category.
7. Full run, 61 tasks x 2 agents x 3 reps, then the report and the results file.
