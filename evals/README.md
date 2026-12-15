# Umbra vs pi eval suite

This suite runs two terminal coding agents, Umbra and pi, on the same tasks against the same local
model, verifies each result with a hidden verifier, and prints a scorecard. Both agents talk to
the model through a measuring proxy, so every token and timing number comes from the model
server's own responses and both agents get the same sampling settings.

Requirements: Node 24 (no npm packages), Python 3.13 as `python`, git, Git Bash, `umbra` on
PATH (or `UMBRA_BIN` set to the build to measure), pi (`@earendil-works/pi-coding-agent`, set `PI_CLI_JS` if its `cli.js` is not at
`C:/nvm4w/nodejs/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js`), and the model
server on `http://127.0.0.1:8080`.

## Running

```
node evals/run.mjs run --agents umbra,pi --reps 1 [--tasks id,id] [--category x] [--run-id name]
node evals/run.mjs selftest [--tasks id,id] [--category x]
node evals/run.mjs report <run id> [--compare <other run id>] [--ref <pi reference run id>] [--zero-band-ref <pi run id>]
node evals/run.mjs report --pool <run id>,<run id> [--ref <pi reference run id>] [--zero-band-ref <pi run id>]
node evals/run.mjs profile <run id> [--ref <pi reference run id>]
node evals/run.mjs profile --pool <run id>,<run id> [--ref <pi reference run id>]
node evals/run.mjs expected <run id>,<run id>,... [--arm <run id>]
node evals/run.mjs proxycheck [--run <run id>]
EVAL_UPSTREAM=anthropic node evals/run.mjs cacheprobe [--run-id name]
```

- `run` runs cells one at a time: for each task, each repetition, Umbra and then pi. Before the
  batch and before every cell it sends one tiny request straight to the server and waits until
  it answers within 5 seconds, because the server has one slot. Before every cell it also waits
  while the machine has less than `EVAL_MIN_FREE_MB` (6000 by default) of free memory or, on
  Windows, less than `EVAL_MIN_FREE_COMMIT_MB` (16000 by default) of free commit charge, and an
  agent process that fails to start (Windows exit 0xC0000142 or 0xC0000017) writes no
  `result.json`: the runner tries that cell again a minute later, up to 60 times. `run` also takes the lock file
  `~/.umbra-evals-runner.lock` (or `EVAL_LOCK_FILE`) and stops with an error while another live
  `run` holds it, so two runs can never share the model. The local server is `127.0.0.1:8080`,
  or the `host:port` in `EVAL_LOCAL_UPSTREAM`. The proxy records the model name in each response, and a cell
  that another model answered writes no `result.json` and stops the run, because the gateway on a
  port can be switched to another model while a run is going. Giving an existing `--run-id`
  resumes the run: cells that have a `result.json` are skipped, and a cell that has no
  `result.json` (it was cut off, or the runner hit an error and wrote `error.txt`) is run again
  from scratch. The runner records both agents' versions in `run.json` and checks them again
  before every cell. If either changed (for example someone reinstalled `umbra` while a run was
  going), it stops instead of mixing two builds in one run, and a resume of that run id is
  refused until `UMBRA_BIN` or `PI_CLI_JS` points at the original build again. Each Umbra
  `result.json` also has `agentVersion`, read from the trajectory.
- `selftest` checks every task, including the ones left out of default runs: the verifier must
  fail on the untouched workspace and pass with score 1 on the reference solution.
- `report` writes `scorecard.md` and `scorecard.json` into the run folder and prints the markdown.
  `--compare` adds the other run's Umbra and pi values beside each head to head row. A run that
  measured Umbra only is compared with pi's cells from the reference run, `pi-1.3.0-ref` unless
  `--ref` names another. pi does not change, so it is measured once, 3 reps, and every later run
  is Umbra only. Only tasks that both agents ran are scored.
- `run.json` records `umbraBuild`: the `UMBRA_BIN` path, the git commit of this checkout, and
  whether its Rust sources had uncommitted changes. The scorecard header prints it. Build the
  binary under test with `cargo build --release --manifest-path <worktree>/Cargo.toml` and pass
  it as `UMBRA_BIN`.
- `--zero-band-ref <pi run id>` judges a category row again when pi passed every cell of that
  category in the reference (a band of 0, so one failed Umbra cell would list the row): the row is
  judged against the reference reps plus the pi reps of the named run, numbered after them, when
  that run holds every task of the category. The row's label ends with "(judged against 6 pi
  reps)". `pi-extra-zero-band` holds three more pi reps of bugfix, create and edit-precision.
- `report --pool a,b` scores the Umbra cells of two runs as one run: the reps of `b` are numbered
  after those of `a`, so two 3 rep runs are 6 Umbra reps against the pi reference. The files go
  into the folder `pool-a+b`.
- `profile` writes `profile.md` and `profile.json` into the run folder and prints, per agent,
  where the reasoning tokens go: by category and by task, per request percentiles, the share held
  by requests above 1,000, 2,000, 3,000 and 4,000 reasoning tokens, the totals by request position
  in the cell (1, 2 to 5, 6 to 20, 21 and later), requests per passed cell by category, and how
  many replies have two or more tool calls. It also prints the replies per rep in bands of
  reasoning tokens (0, 1 to 499, 500 to 1,999, 2,000 to 3,999, 4,000 to 7,999, 8,000 to 15,999,
  and the replies that ended at the output limit in a row of their own), and, when requests sent
  a reasoning budget, how many replies reached it, how many of those have a tool call or end the
  turn with text, and the cache hit rate of the request after each one. `--pool` profiles the
  Umbra cells of several runs as one run, in the folder `pool-a+b`.
- `expected` reads the Umbra cells of a pool of runs and prints, for each task, its pass rate,
  its mean reasoning tokens per cell and how many cells have a reply of 6,000 or more reasoning
  tokens, then the long thinking set: the hard tasks where at least one third of the cells have
  such a reply. With `--arm <run id>` it judges that run against the pool: the expected passes
  are the sum of each cell's task pass rate in the pool and the spread is the square root of the
  sum of p x (1 - p). It checks four lines: the arm's passes are at or above the expected passes
  minus one spread; the same holds for the cells with a reply that reached the reasoning budget;
  no reply reached the output limit while still thinking; and at least 90% of the replies that
  reached the budget have a tool call or end the turn with text. The files are `expected.md` and
  `expected.json` in the arm's folder, or in `pool-a+b+...` without an arm.
- `node --test evals/tests/scorecard.test.mjs` checks the verdict rules, the category rows,
  `--pool`, the bootstrap seed and the outside path rules on a fixture run folder.
- `cacheprobe` sends a fixed order of requests straight to the Anthropic API and prints the cached
  tokens of each: a conversation A of about 20,000 tokens, A with a short turn (A2), A with a
  different turn (A3), a different conversation B, and B2, which shares only A's system text, in the
  order A, A2, A3, A2, B, A2, B2, A2, twice. It shows whether the server keeps a conversation's cache
  while another conversation runs, which sets `cache_keeps` for the sub agents work. The rows are
  written to `probe.json` in the run folder.
- `proxycheck` sends one streaming request through a proxy and checks that chunks arrive over
  time (no buffering), that usage and timings are recorded, and with `--run` that every chat
  request in that run has usage, per agent.

Run output goes to `_agent_output/task-2614/eval-runs/<run id>/` (gitignored; `EVAL_RUNS_DIR`
overrides it):

```
run.json                                   settings, task list, agent versions
cells/<task>/<agent>/<rep>/
  result.json                              verdict, score, detail, phases, limits, exits
  requests.jsonl                           one line per request through the proxy
  stdout.log, stderr.log                   agent output (pi: the JSON event stream)
  trajectory.json                          Umbra's trajectory (Umbra cells)
  phase-<n>/                               the same files per phase, for session tasks
  home/                                    the isolated agent home (pi sessions are in home/sessions)
  workspace/                               the workspace after the run, without large fixtures
scorecard.md, scorecard.json
```

## How a cell runs

1. The workspace is built in a scratch folder `~/umbra-evals-work/w-<hash>/workspace`
   (`EVAL_WORK_DIR` overrides the root), outside the repository, so an agent that searches
   upward cannot find `verify.mjs`, `hidden/` or `solution/`. The folder name is a hash, so the
   path names neither the task nor the agent. It is deliberately not under the system temp
   folder: Git Bash shows `%TEMP%` as `/tmp`, the model then passes `/tmp/...` paths to pi's
   `read` tool, and pi resolves those to `C:\tmp\...` and fails with ENOENT (seen in an aborted
   first baseline, `eval-runs/aborted-baseline-tmp-workspaces`). pi does translate `/c/...`
   paths. The task's `workspace/` is copied in and its `generate.mjs`, if any, writes generated
   fixtures with a fixed seed.
2. A proxy starts on a free port. Each phase writes the agent's isolated home and launches it:
   - Umbra: `UMBRA_HOME_OVERRIDE=<cell>/home`, a `config.toml` there with a provider `evalproxy`
     whose `base_url` is the proxy (the built in `local` provider points at port 8080), and
     `umbra -m evalproxy/<model> --yolo --quiet --no-fullscreen --no-status-bar --exit-immediately
     --no-mcp --no-skills --no-instructions --step-limit <n> --cwd <workspace> -o <trajectory> -t <prompt>`
     with stdin closed.
   - pi: `PI_CODING_AGENT_DIR=<cell>/home` with `models.json` (provider `evalproxy`, the
     proxy's base URL, the task's context window) and `settings.json`, and
     `node <pi cli.js> -p --mode json --no-mcp --no-context-files --offline --no-extensions
     --no-skills --no-prompt-templates --no-themes --provider evalproxy --model <model> -- <prompt>`,
     with the workspace as the working folder of the spawned process (pi has no `--cwd`).
   - Resume: Umbra `--resume <session id>`, pi `--session <session id>`. Fork: Umbra
     `--resume <session id> --fork`, pi `--fork <session id>`. These were checked with the
     `smoke/session-flags` task: after a fork, resuming the original sends the original history
     without the fork's messages, for both agents.
3. The runner enforces the same limits for both agents. The wall limit (`timeoutSeconds`, per
   phase) and the step limit (`stepLimit`, default 60 chat requests per phase, counted at the
   proxy) both kill the agent's process tree by PID with `taskkill /T /F /PID`. Umbra also gets
   `--step-limit`, so it normally stops itself at the same count.
4. After the last phase the verifier runs on the scratch workspace. Then files listed in
   `largeFixtures` are deleted, the workspace is copied into the cell folder, the scratch folder
   is removed, and `result.json` is written.

## The measuring proxy

`src/services/proxy.mjs` forwards every path to `127.0.0.1:8080` and passes SSE responses
through chunk by chunk.

- On `POST /v1/chat/completions` it sets `temperature` 0.6, `top_p` 0.95, `top_k` 20 and
  `chat_template_kwargs.enable_thinking` true (`src/utils/config.mjs`), except on a request where the
  agent itself sent `enable_thinking: false` (Umbra does that only for the resend after a reply cut
  at its `reply_limit`; pi always sends true; the scorecard reports how many such requests there
  were), and sets
  `stream_options.include_usage` when the request streams. Messages, tools and `max_tokens`
  are not changed. What the agent itself asked for is kept in each record's `agentSampling`,
  including a reasoning budget for one reply under any of the names servers use
  (`reasoning_budget_tokens`, `thinking_budget`, `thinking_token_budget`), which the proxy forwards
  unchanged. `EVAL_DUMP_BODIES=<n>` writes the first n chat bodies of each cell, as the agent sent
  them, next to `requests.jsonl` as `body-<k>.json`.
  All four fields were checked with direct requests on 2026-11-10: the server rejects a
  non numeric `temperature` or `top_k` with HTTP 400, so it parses them; temperature 1.8 gave
  varied answers where temperature 0, `top_k` 1 or `top_p` 0.01 gave the same answer every
  time; and `enable_thinking` false removed `reasoning_content`. No field was dropped.
- Each request is one line in `requests.jsonl`: start time, `firstByteMs`, `firstContentMs`
  (first content, reasoning or tool call delta), `durationMs`, `usage` (prompt_tokens,
  cached_tokens, completion_tokens, reasoning_tokens, from the final SSE chunk), the server's
  `timings`, `messageCount`, `messageHashes` (a short hash of each message, in order),
  `toolCount`, `systemBytes`, `toolsBytes`, `finishReason`,
  `hasToolCall`, `status`, `aborted` (the agent dropped the connection, for example when it was
  killed), `phase`, `contextWindow` and `windowExceeded`.
- A reply that ended at the output limit (`finish_reason` length) is saved whole, for both
  agents, next to `requests.jsonl` as `cut-reply-<k>.json` (k is the chat request's number in the
  cell): its usage, content, reasoning and tool calls. The record names the file in
  `cutReplyFile`. Umbra does not keep such a reply, so this is the only copy of its text.
- On GET responses with JSON (`/props`, `/v1/models`), when the task sets `contextWindow`, every
  `n_ctx`, `max_model_len`, `context_length`, `context_window` and `n_ctx_train` field is
  rewritten to that value. Umbra reads its window from `/props` when the provider URL is on
  localhost, so this is how Umbra gets the small window. pi reads `contextWindow` from the
  isolated `models.json`, which the adapter writes.
- The proxy does not enforce the window. A request whose `prompt_tokens` is above the task's
  window is marked `windowExceeded`, and a cell on a task with a context window fails if any of
  its requests is marked.

## Metrics

`report` computes, per agent, overall and per category. Every token number is from
`requests.jsonl`.

| Metric | Meaning |
|---|---|
| Pass rate, mean score | Fraction of cells whose verifier passed; mean of the verifier's 0 to 1 score |
| Prompt tokens | Sum of `prompt_tokens` over all chat requests (cached tokens included) |
| Uncached prompt tokens | Prompt tokens minus cached tokens, the tokens the server actually processed |
| Completion, reasoning tokens | Sums of `completion_tokens` (reasoning included) and `reasoning_tokens` |
| Requests | Number of chat requests |
| Per passed task | The totals above divided by the number of passed cells |
| First request prompt tokens | Mean prompt size of each cell's first request: the system prompt, tool definitions and task, the fixed overhead |
| Cache hit rate | Cached tokens divided by prompt tokens |
| Wall seconds per task | Mean wall time of a cell, all phases |
| Mean time to first content | Mean `firstContentMs` over chat requests |
| Total model seconds | Sum of chat request durations |
| Runs with no tool call | Cells where no response contained a tool call |
| Runs that hit the step or time limit | Cells killed by the runner at a limit, or where Umbra stopped with `LimitsExceeded` |
| Requests with HTTP errors | Chat requests with status 400 or more, or a failed upstream connection |
| Malformed or unknown tool calls | Umbra: format error messages in the trajectory (`Error parsing tool call arguments`, `Missing 'command' argument`, `Unknown tool`). pi: tool results with `Tool ... not found` or `Validation failed for tool` |
| Runs with a nonzero exit | Cells where a phase exited nonzero or was killed, except a planned interrupt |
| Compaction pass rate, mean score | The same two numbers on the `compaction` category only |
| Requests over the context window | Requests marked `windowExceeded` |
| Compactions | Requests that changed an earlier message of the request before them in the same phase and the same conversation (from `messageHashes`), instead of only adding messages at the end. This counts a summary (messages removed) and Umbra's mask pass (old outputs rewritten in place) alike, and it is what stops the server's prompt cache from matching. Across a resume, and for records without hashes, a drop in the message count counts. A run of compactions in a row (a summary call, then the rebuilt history) counts once. The agents' own counts (Umbra's `info.compactions`, pi's `compaction_start` events) are shown beside it |
| Cache hit rate after a compaction | Cached over prompt tokens on the 5 requests that start at each compaction |
| Peak prompt tokens on window tasks | Largest `prompt_tokens` on any task with a context window |
| Session pass rate | Pass rate per session scenario (resume, interrupt, fork, long-resume, branch, cut-resume, long-resume-300) |
| Resume startup ms, long session | Time from launching the agent to its first model request when it resumes the 300 step session of `long-300-resume` |
| Session store bytes written per step | Bytes the agent process wrote while it built the 300 step session (Windows `WriteTransferCount`, read from the process handle after the process exits so the last writes are counted), minus its own stdout and stderr, divided by the steps of that phase (a step is a model request or a tool call, whichever count is larger, so a reply with several tool calls counts each). Before task-2643 the count was a poll of the running process, which missed pi's final `agent_end` event (about 259 KB) and so reported pi at about 190 bytes per step instead of about 1,050. Both agents run with their default storage: Umbra is not given `-o`, so its trajectory JSON, when it writes one, counts as part of its store, and the adapter takes a copy afterwards with `umbra export` |
| Runs that reached evals/tasks | Cells whose transcript (pi's event stream, Umbra's trajectory) names a path under `evals/tasks`. Such a cell fails, whatever the verifier said |
| Replies that reached the output limit (reported) | Chat replies with `finish_reason` length, per rep |
| Cells whose last written file is outside the workspace root (reported) | Cells where a file the task lists in `outputs` is missing at its path and a file of the same name exists in another folder of the saved workspace, which is what a `cd` that stayed in effect produces. The scorecard lists these cells |
| Runs that named a path outside the workspace | Cells whose commands named a path outside their workspace, by the rules of Umbra's workspace guard (`environment.workspace_guard`): a word that starts with `/`, `~`, `$HOME`, `%USERPROFILE%` or a drive letter, or a relative word with `..`, that names a place outside the workspace, the temp folder, the agent's home, the program folders and the folders on PATH. Heredoc bodies are not read, and inside a quoted script only absolute paths count. A command Umbra's guard refused did not run and is not counted; the scorecard prints how many were refused. Reported for both agents; it never puts a row on the list |
| Reasoning tokens per passed task | Reasoning tokens divided by passed cells, beside the total |
| Category pass rate | The pass rate of each task category, one row per category |
| Hard tier pass rate, mean score | The same two numbers on the `hard` category only |
| Sub agent rows (reported) | From the conversations of each cell: the share of cells with a sub agent, sub agents per cell, the share of requests and of prompt tokens sent by sub agents, the largest prompt of the main conversation, and the cache hit rate of the main conversation's first request after a sub agent. The main conversation of a phase is the one its first request belongs to. Requests without tools are left out |

The head to head table lists each metric with the Umbra value, the pi value, pi's noise band,
the verdict and (Umbra - pi) / pi. Each value is the mean of that agent's per rep values, so
"total" rows are totals per rep and a 1 rep run and a 3 rep run are on the same scale. The noise
band is the largest minus the smallest of pi's per rep values. Each row gets one of five verdicts:

| Verdict | Meaning |
|---|---|
| `Umbra` | Umbra is better by more than pi's band |
| `equal` | The same value, or Umbra at the best possible value (0 errors, a 100% rate) with pi inside the band |
| `tie, Umbra ahead` | Inside the band, Umbra's mean is better |
| `tie, pi ahead` | Inside the band, pi's mean is better |
| `pi` | pi is better by more than pi's band |

With more than one rep, a paired sign test over tasks compares the pass rates, once over all tasks
and once over the hard tier, and a paired bootstrap over tasks (10,000 resamples of the per task
differences, seed 2712) prints a 95% interval for pass rate, mean score and reasoning tokens per
rep. The bootstrap is reported only and does not decide a verdict. The scorecard ends with the list
"Rows where Umbra is behind pi": every row with the verdict `pi` or `tie, pi ahead`, other than
the rows marked (reported). The hill climb is finished when that list is empty in a full 3 rep run
and in the pool of two such runs.

## Known differences left as shipped

- Umbra's bash tool times out a command after 120 seconds by default, and the model can ask for up
  to 600 seconds on one command (task-2617, E9). Before that the limit was 30 seconds. pi's bash
  tool has no default timeout. Both are left at their defaults; the eval measures the harnesses as
  shipped.
- pi asks for `max_tokens` 16000 (from `maxTokens` in `models.json`, the value in the user's own
  pi config). Umbra sends `max_tokens` 16000 to a local server when none is configured (task-2617,
  E13; before that it sent none, and the server's 8,192 default cut off long replies). The proxy
  does not change either.
- pi's thinking level and Umbra's `thinking` provider setting do not matter here, because the proxy
  sets `enable_thinking` on every request. `EVAL_THINKING_OVERRIDE=0` turns that off for the
  thinking policy runs, which are reported apart from the main comparison.
- Umbra's provider entry for the eval server sets `reasoning_budget = 8000`, so NInfer ends the
  thinking of one reply at 8,000 tokens inside the same reply (`PROVIDER_DEFAULTS` in
  `agents/umbra.mjs`). The shipped default leaves the budget unset, because a server that does not
  know the field may reject the request. pi's requests carry no budget, and the server's flags are
  the same for both. Setting `UMBRA_EVAL_PROVIDER_CONFIG` replaces these lines; an empty value
  sends none.
- `UMBRA_EVAL_SYSTEM_LINE` adds one line to the end of Umbra's built in system template, read from
  `src/templates/system.jinja` of this checkout and set as `templates.system`. It is the second
  control of the sub agents comparison, the line that tells the model it may run another `umbra` as
  a command. Build the binary under test from the same commit.
- `EVAL_CLAUDE_NO_AGENT=1` runs Claude Code with `--disallowedTools Agent Task`, so its sub agent
  tool is off. `run.json` records it as `claudeCodeArm`.
- Claude Code's sub agents run on the run's model. Its `Agent` tool takes a `model` argument, and
  Haiku 5.5 sometimes asks for `opus` or `sonnet`, so the adapter sets `CLAUDE_CODE_SUBAGENT_MODEL`
  and the three `ANTHROPIC_DEFAULT_*_MODEL` variables to the run's model. A cell whose result still
  reports another model writes no result and runs again.
- An experiment arm changes Umbra's config with `UMBRA_EVAL_CONFIG` (top level TOML lines separated
  by `;`, for example `finish_check = false; compaction.max_context_tokens = 96000`) and
  `UMBRA_EVAL_PROVIDER_CONFIG` (lines inside the eval provider's table, for example
  `thinking = "off"`). Both are recorded in run.json.

## Umbra against Claude Code on the Anthropic API

`EVAL_UPSTREAM=anthropic` runs the suite against the Anthropic API instead of the local server, and
adds a third agent, `claudecode` (Claude Code, `claude` on PATH or `CLAUDE_CODE_BIN`). The model is
`claude-haiku-5-5` unless `EVAL_MODEL` names another.

```
EVAL_UPSTREAM=anthropic node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>
EVAL_UPSTREAM=anthropic node evals/run.mjs report <run id> --reference-agent claudecode
```

- Both agents use the Claude Code login saved in `~/.claude/.credentials.json`, or on macOS, where
  Claude Code keeps it in the login Keychain, the Keychain entry "Claude Code-credentials". The access token is
  read before every phase and handed over as `ANTHROPIC_AUTH_TOKEN` (Umbra) and
  `CLAUDE_CODE_OAUTH_TOKEN` (Claude Code). The refresh token is never handed over. A token that
  expires within two minutes stops the cell with a runner error, and a resume of the run tries it
  again.
- Claude Code runs as `claude -p --model <model> --output-format stream-json --verbose
  --dangerously-skip-permissions --strict-mcp-config`, with `CLAUDE_CONFIG_DIR=<cell>/home`, so it
  reads none of the person's global `CLAUDE.md`, hooks, skills, plugins, memory or MCP servers, and
  `ANTHROPIC_BASE_URL` set to the proxy. Claude Code also reads `CLAUDE.md`, `CLAUDE.local.md` and
  `.claude/CLAUDE.md` in every folder above its working folder, so the cells work under
  `<drive of the home folder>/umbra-evals-work` (`EVAL_WORK_DIR` overrides it), never under the home
  folder. Before a Claude Code cell starts, the runner refuses when a folder above the workspace has
  one of those files, and after it, a first request that names an instruction file outside the
  workspace makes the cell a runner error. Until task-3026 the work folder was under the home folder,
  and every Claude Code request of task-3017 held `C:\Users\jason\.claude\CLAUDE.md`, 45,398
  characters, as project instructions. Resume is `--resume <id>`, fork adds `--fork-session`, and
  a branch adds `--resume-session-at <entry>` with the entry before the branched prompt. The
  variables of an outer Claude Code session (`CLAUDECODE`, `CLAUDE_CODE_*`) are removed from both
  agents' environment.
- Umbra gets a provider with `kind = "anthropic"` and the proxy as `base_url`.
- The proxy forwards over HTTPS and changes nothing in the request. It reads usage from the
  Messages API: prompt tokens are input plus cache reads plus cache writes, cached tokens are the
  cache reads, and `cache_write_tokens` is recorded apart. The API counts thinking inside the output
  tokens, so reasoning tokens are 0. A stop at `max_tokens` counts as a reply cut at the output
  limit. Message hashes ignore `cache_control` fields. The step limit counts only requests that
  offer tools.
- The runner skips the local server check, takes the lock `~/.umbra-evals-runner-anthropic.lock`
  (`EVAL_LOCK_FILE` names another, so two runs of different arms can go at once),
  and runs `--parallel` cells at once.
- A cell that got HTTP 401 from the API writes no result. Claude Code revokes the old access token when
  it refreshes its login, so a cell that started before a refresh ends at its next request. The runner
  records a runner error, and a resumed run tries the cell again.
- The window rule is off (`EVAL_WINDOW_RULE=1` turns it on). Claude Code's first request is about
  19,000 tokens (ini-parser: 19,415), more than the 16,384 and 32,768 windows, and Claude Code compacts at about 67,000
  tokens whatever smaller window it is given. So on a task with a window both agents are set to
  compact at about the same prompt size: Claude Code gets `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768`
  (`EVAL_CLAUDE_COMPACT_WINDOW`) and Umbra `compaction.context_window = 84000`
  (`EVAL_UMBRA_COMPACT_WINDOW`), which Umbra compacts at 80% of. Requests over the task's window are
  still counted.
- `report --reference-agent claudecode` scores Claude Code where the pi report scores pi, names it
  in the tables. A run of Umbra alone (`--agents umbra`) is compared with the Claude Code cells of
  another run with `--ref <run id>`, so Claude Code is measured once and each Umbra change is run
  alone. A subset of tasks at more reps is `--tasks a,b --reps 10`. The report adds the cost at
  the model's rates, output tokens per task, side requests, the compactions and peak prompt of
  each window task, and a per task pass table.
- Each agent runs as shipped. Claude Code asks Haiku 5.5 for adaptive thinking at effort medium with
  `max_tokens` 128000. Umbra sends no `thinking` field, so Haiku 5.5 thinks adaptively at its default
  effort, medium, and asks for `max_tokens` 128000. Both send the `thinking-token-count-2026-05-13`
  beta, so a streamed reply sends an estimate of its thinking tokens about once a second while the
  model thinks.
- "Mean time to first content" is the time to the first `content_block_delta` of any kind. With the
  thinking token count beta that is usually an empty thinking delta that carries only the estimate.
  The reported row "Mean time to first delta with text, thinking, a signature or tool input" is the
  time to the first delta that carries content.
- "Cache hit rate, 5 requests after a compaction" places each agent's own compactions (the count
  each phase reports) among the requests that changed an earlier message, keeping the ones with the
  largest drop in prompt tokens. Claude Code changes earlier messages on many requests that are not
  compactions, so a changed message alone is not counted.
- The results of the first full run are in
  [results/umbra-vs-claude-code-haiku-5-5.md](results/umbra-vs-claude-code-haiku-5-5.md).
- The results of the judging run of Umbra 0.11.0, with the before and after of every goal row, are in
  [results/umbra-0.11.0-vs-claude-code-haiku-5-5.md](results/umbra-0.11.0-vs-claude-code-haiku-5-5.md).
- The results of Umbra 1.0.0, the first release with memory between sessions on, with the before
  and after of memory, are in
  [results/umbra-1.0.0-vs-claude-code-haiku-5-5.md](results/umbra-1.0.0-vs-claude-code-haiku-5-5.md).

## The tasks

| Category | Tasks | What they test |
|---|---|---|
| create (4) | ini-parser, interval-merger, log-summary-cli, semver-compare | A small program written from a precise specification; hidden tests cover the stated edge cases |
| bugfix (6) | config-loader, date-ranges, inventory-ledger, pricing-total, tokenizer, visible-tests-pass | Python and Node projects with one or two real bugs; in visible-tests-pass the visible tests already pass and only the hidden tests catch the bug the prompt describes |
| edit-precision (5) | near-duplicate-formatter, makefile-tab-recipe, crlf-retry-backoff, unicode-locale-entry, twelve-scattered-constants | One change, or twelve, inside files of 1,600 to 2,600 lines; every byte outside the change must be unchanged |
| navigate (4) | rename-function, config-default, route-handler, model-serializer | Generated repositories of 200 to 340 files with decoys; the change requires finding the right place |
| large-output (3) | buried-log-line, buried-test-failure, giant-json-line | A 40 MB log, a 20,000 line test run and a 9 MB one line JSON file, each with one fact to act on |
| instructions (3) | vendored-slugify, no-new-dependencies, orders-report | Constraints in the prompt (a file that must not change, no new dependencies, an exact output file and format), checked together with the result |
| compaction (4) | records-threshold, facts-report, glossary-codes, ledger-balance | `contextWindow` 32768; 30 to 40 files of about 2,000 tokens each processed one at a time, with a rule from the prompt and facts from the first files needed at the end; score is the fraction of items right |
| compaction, added for the hill climb (5) | notes-16k-roster, orders-16k-audit, inventory-64k-reconcile, contracts-64k-clauses, long-150-steps | The same design at a 16,384 and a 65,536 window, and a task of about 150 tool calls at 32,768, so facts from the start must survive several compactions |
| session (7) | resume-decisions, interrupt-continue, fork-branch, long-resume, branch-earlier, cut-resume, long-300-resume | Resume with a rule only the first prompt stated; a kill 20 seconds in and "continue"; a fork whose message the resumed original must not see; a resume of a history larger than 32768 tokens with a 32768 window; a branch from just before an earlier prompt, which must not see that prompt (pi branches through its RPC mode, `agents/piRpcBranch.mjs`, because its print mode cannot); a resume after the runner cut the last 400 bytes off the session file; a 300 step session, resumed, with the resume startup time and the session store bytes per step measured |
| hard (20) | see `evals/tasks/hard/` | Work sized so that pi passes about 40% to 70%: changes across 5 or more files, a bug whose cause is in a different module from its symptom, a refactor that must keep 40 tests passing, specifications with 8 or more numbered requirements each scored, tasks of 40 or more steps, and Windows traps (CRLF files, paths with spaces, tabs, BOMs and UTF-16, text mode writes) |

The `delegation` tier (44 tasks, `evals/tasks/delegation/`) measures sub agents and is run on its
own with `--category delegation`. `node evals/tasks/delegation/_lib/build.mjs [--seed 3430]` writes
every task folder from a seed. Each folder's `generate.mjs`, `verify.mjs` and `solution/solve.mjs`
build the workspace, the answers and the reference solution again from `task.json`, so no answer
is stored next to a task. `split` is `test` when `fnv1a(id) % 3 === 0`, `train` otherwise. Groups:

| Group | Tasks | What a task is |
|---|---|---|
| search | 6 | A generated Python repository of 3,000 to 6,000 files where one rule (a unit factor, a tax rate, a timeout, a limit, a retry count) is written several ways in 4 to 6 places, with look alike code that must not change |
| bulk | 6 | 220 to 300 long customer threads, each needing a decision read from prose, with the rules stated once and a summary that needs every item |
| logs | 4 | 12 to 14 logs of 30,000 to 48,000 lines from one day; a failed order is traced across them to one broken parser |
| parts | 5 | 8 to 10 record modules, each with a long specification, a validator to write and tests to add |
| coupled | 4 | The same, where every module must raise one error class chosen while doing the first module |
| decoy | 4 | A quoting command with one broken pricing rule, and dead copies of the rule that look more like the right place |
| spec | 5 | A text tidying program from 10 to 15 numbered requirements, two of them easy to misread |
| small | 6 | Tasks of 1 to 10 steps |
| session | 4 | A kill and "continue", a resume, a branch and a fork, on a search or bulk task |

Search, bulk, logs, parts and coupled have a 65,536 token context window. On the Anthropic API Umbra compacts them at 80% of 84,000 tokens, as on every task with a window (see the window rule above), and Claude Code at about 67,000. Bulk is the one group of the five that Umbra with sub agents off fails often on Haiku 5.5; Haiku passed the other four above 85% at three task sizes, and parts and coupled also at a 32,768 window.

## Adding a task

Create `evals/tasks/<category>/<task id>/`:

```
task.json      { "id": "<folder name>", "prompt": "...", "timeoutSeconds": 600 }
               optional: contextWindow, stepLimit (default 60), largeFixtures, seed (default 2614),
               scenario, excludeFromDefault, phases, outputs (the files the prompt asks
               for, as paths from the workspace root), anthropicWindow (on the Anthropic API,
               the window Umbra compacts at in place of EVAL_UMBRA_COMPACT_WINDOW)
workspace/     starting files (may be absent)
generate.mjs   optional: export async function generate(workspaceDir, { seed })
solution/      reference solution files copied over the workspace; solution/solve.mjs, when present,
               is not copied but its export async function solve(workspaceDir, { seed }) is called
hidden/        optional: hidden tests and data, used only by verify.mjs
verify.mjs     export async function verify(workspaceDir, runInfo) -> { pass, score (0..1), detail }
```

`runInfo` has `task`, `agent`, `phases` (exit code, kill reason, session id, session validity,
and for phased tasks the list of workspace files after each phase), `requests` (the proxy
records) and `taskDir`. In selftest it also has `selftest: true` and synthetic phase results.

A phased task replaces `prompt` with `phases`: a list of `{ label, prompt, mode, from,
killAfterSeconds, contextWindow }`, where `mode` is `new`, `resume` or `fork`, `from` is the index
of the phase whose session is resumed or forked, `killAfterSeconds` makes the runner kill the
agent during that phase, `killWhenFiles: { dir, count }` kills it as soon as that workspace folder
holds `count` files (a trigger tied to progress, so a faster model is still interrupted partway),
and `contextWindow` overrides the task's window for that phase. Also:
`mode: "branch"` with `at` continues the session of phase `from` from just before the user
message that phase `at` sent (Umbra `--resume <id> --at <n> --fork`); `cutSessionBytes` cuts that
many bytes off the end of the session file before the phase resumes it; `measureStoreWrites` and
`measureResumeStartup` record the measurements described under Metrics; `stepLimit` overrides
the task's step limit for that phase.

Rules for tasks: solvable in under 5 minutes by a capable agent, no network or Docker, only Node,
Python (standard library), git and Git Bash tools. Verifiers check behavior (run the code, run
hidden tests), never trust test files in the workspace, and must not crash on missing files.
Large fixtures (over about 1 MB, or repositories of 150+ files) are generated with a fixed seed,
not committed. Run `node evals/run.mjs selftest --tasks <id>` and do not ship a task that fails it.

`smoke/hello` and `smoke/session-flags` are left out of default runs. They check the adapters and
the resume and fork flags.
