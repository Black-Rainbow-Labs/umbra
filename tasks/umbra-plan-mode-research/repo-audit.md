# Plan mode audit of the Umbra repository (task-3157)

Read only audit of the worktree `C:/jason/dev/umbra/.claude/worktrees/task-3157` at commit 8daedb2.
Paths are relative to that worktree unless they start with `C:/`. Line numbers are from this commit.
Numbers marked "derived" were computed from run folders on disk
(`C:/jason/agent-evidence/umbra/task-3130/eval-runs/`), not copied from a results page.

## 1. What exists today in src/

### Modes

There are three modes and none of them is about planning. `src/models/config.rs:34-41` defines
`Mode::{Confirm, Yolo, Human}`. `docs/modes.md:6-10` describes them: confirm asks before each
command, yolo runs without asking, human means the person types the commands.

There is no plan mode, no read only mode, no todo or plan tool, no subagent and no hooks:

- `docs/feature-comparison.md:37-40` lists "Subagents", "Hooks", "Plan mode" and "Todo list tool" as
  `no` for Umbra, and `yes` for Claude Code and opencode (Plan mode is "not documented" for Codex).
- `docs/feature-comparison.md:61` gives the stated substitute: "Ask for a plan in the task. The model
  writes it in its reply and the turn ends, so you can answer it".
- `docs/feature-comparison.md:52-54` says the rows marked no are left out on purpose, "to keep the
  loop as small and as easy to follow as mini-swe-agent's".
- `docs/product-overview.md:79` and `docs/acp.md:113` repeat it. ACP sends no `plan` updates "because
  it keeps no todo list".
- A grep of `src/` for plan, todo and read only finds nothing that is a feature. The only hits are
  prompt text (below) and a Mermaid sample in `src/ui/markdown.rs:1113`.

### The tool set the model gets

Built in `Agent::rebuild_tools`, `src/services/agent_service.rs:255-279`:

| Tool | Where | Condition |
|---|---|---|
| `bash` | `tool_specs`, `agent_service.rs:1748-1757` | always in tool mode. Text mode sends no tools (`agent_service.rs:258-259`) and the model writes an `umbra_bash` block |
| `edit` | spec `src/services/edit_tool_service.rs:52-67`, inserted at `agent_service.rs:268-270` | `edit_tool` on (default), tool mode, local environment (`agent_service.rs:283-286`) |
| `tool_search` | `agent_service.rs:261-264` | only when MCP definitions are deferred |
| `recall`, `remember` | `agent_service.rs:271-273`, run at `agent_service.rs:1404` | memory on (default since 1.0.0) |
| `mcp__<server>__<tool>` | `agent_service.rs:1755` | one per ready MCP server tool |

For Claude models the `bash` description is replaced by `claude_bash_description`
(`agent_service.rs:1741-1744`). The `edit` tool is dispatched at `agent_service.rs:1403` through
`run_edit`.

### Where the system prompt is built

`src/templates/system.jinja` (included at `src/services/prompt_service.rs:12`, rendered by
`render_prompts`, `agent_service.rs:501`). Text that bears on planning:

- `system.jinja:6-15` "How to work": a request to change something means "do all of it. Read the
  relevant code, make the change, run the build or tests that check it, fix what fails, and then
  report". An unclear request: "ask one short question instead of guessing" (`:14`), or, for a Claude
  model in a run nobody can answer, choose the most reasonable reading and say which (`:11-12`).
- `system.jinja:25-27` "Ending your turn": "While you are working, every reply runs at least one
  command. Do not stop to describe a plan you could carry out." A reply with no command ends the turn.
  This line works against a plan mode that ends the turn with a plan, and would need a branch.
- `system.jinja:29` an optional requirement check line (`requirement_check = "prompt"`).
- `src/templates/instance_tools.jinja:29` (mini-swe-agent style `finish = "submit"`) tells the model to
  put "your analysis and plan" in reasoning text.
- The system prompt is written once at session start and kept on resume
  (`docs/how-it-works.md:142`), so a mode that changed it mid session would break the prompt cache.

### Messages the harness injects mid turn (the nearest existing mechanism)

`src/services/finish_check_service.rs:26-53` holds one message per wording, for example
`REQUIREMENT_CHECK_TEXT` (`:26`) "Before you finish, read the request again and run a check for each
requirement it states", and `SHORT_TURN_CHECK_TEXT` (`:29`). `requirement_check = "short"` is on by
default for the local model, `auto` (off) for the Anthropic provider (commit dedff7a). Queued user lines
are added before the next model call at `agent_service.rs:899-926`.

### Where modes are switched

| Route | Location |
|---|---|
| Config default `mode` | `docs/modes.md:12`, `src/models/config.rs:210` |
| CLI flags `-y/--yolo`, `--mode <confirm\|yolo\|human>` | `src/cli.rs:196-201` for runs, `src/cli.rs:156-161` for `umbra acp` |
| `/mode [confirm\|yolo\|human]` slash command | parsed `src/services/command_service.rs:40,70`, opens a picker `src/ui/actions.rs:33-34`, picker `src/ui/overlay/pickers.rs:57-90`, applied at `agent_service.rs:802` |
| The fullscreen view's request to the agent | `UiRequest::SetMode`, `src/ui/live.rs:43`, applied at `agent_service.rs:331` |
| Confirm prompt answers `/y`, `/u`, `/c` | `src/services/interaction_service.rs:105-109,141-142,230-232` |
| `umbra session mode <m>` from another process | `ControlRequest::Mode`, `src/services/cli_service.rs:210`, applied at `agent_service.rs:349` |
| ACP `session/set_mode`, `session/set_config_option` | `src/services/acp/mod.rs:109`, `src/services/acp/session.rs:225,344-359,383-397`. ACP offers only `confirm` and `yolo` (`session.rs:402-405,420-423`) |
| Header `mode` row | `docs/terminal.md:50` |

There is no key binding for a mode. Tab and Shift+Tab move focus (`docs/terminal.md:309`), and
`src/ui/overlay` uses BackTab only inside overlays.

### Where a tool call is allowed or refused

1. Parse: a reply the parser cannot use is a format error, three in a row end the run
   (`agent_service.rs:868-873`, `docs/how-it-works.md:40-41`).
2. Confirm: `Interaction::confirm`, `src/services/interaction_service.rs:91-92`, returns Run at once
   when the mode is not Confirm, there is no terminal, or every action matches `whitelist_actions`
   (`is_whitelisted`, `:221`). Otherwise it prompts and may return `Reject(reason)`. The decision is
   applied at `agent_service.rs:878-896`. ACP asks the editor instead (`src/services/acp/events.rs:229-230`).
   Confirm is a per command question to a person and is not a restriction on what kind of command runs.
3. Workspace guard: `run_guarded`, `agent_service.rs:1442-1449`, refuses a command whose text names a
   path outside the working directory, in every mode (`docs/modes.md:14-24`). Rules in
   `src/services/workspace_guard_service.rs`. The docs say it "is not a sandbox".
4. `execute_untimed`, `agent_service.rs:1391-1413`, routes to bash, `tool_search`, `edit`, memory, or MCP.
   Nothing there checks whether an action writes.

So a read only mode does not exist and cannot be built by a flag alone. `bash` can write anywhere in
the working directory, and the `edit` tool writes by design (`edit_tool_service.rs:44`).

### Files a plan mode would have to touch

| Concern | File |
|---|---|
| New `Mode` value, or a separate flag | `src/models/config.rs` (enum at :34, default :210) and the settings schema `src/models/settings_schema.rs` (a test fails when a default key has no entry, `docs/architecture.md:150-151`) |
| Parse and switch | `src/cli.rs` (:156-161, :196-201), `src/ui/overlay/pickers.rs` (:57-90), `src/ui/actions.rs:33`, `src/services/command_service.rs`, `src/services/cli_service.rs:210`, `src/services/interaction_service.rs` (`/y`,`/c`,`/u` handling) |
| Restrict tools | `src/services/agent_service.rs` `rebuild_tools` (:257), `execute_untimed` (:1391), `run_guarded` (:1442). A plan mode that hides `edit` and filters bash needs a decision on how to recognize a read only command, since `bash` is the only way the model reads |
| Prompt text | `src/templates/system.jinja` (:25-27 conflicts), or a mid turn message like `finish_check_service.rs` so the system prompt and cache stay unchanged |
| Hand off from plan to edit | a new step in `agent_service.rs` `step` (:831-897) or `reply_ends_turn`, plus the follow up prompt path in `run_service.rs` |
| ACP | `src/services/acp/session.rs` (:344-406), `mod.rs:109`, `events.rs`, and optionally `plan` updates (`docs/acp.md:113`) |
| UI | `src/ui/header.rs` mode row, `src/ui/overlay/pickers.rs`, `docs/terminal.md` |
| Docs and site | `docs/modes.md`, `docs/feature-comparison.md:39-40,61`, `docs/product-overview.md:79`, `docs/acp.md:113`, `docs/command-line.md`, `docs/configuration.md`, `README.md` if the tour changes, and `sites/umbra/src/data/umbraDocumentation.ts` in the black-rainbow-labs-sites repository (`AGENTS.md`, "Every change updates the documentation") |
| Tests | `tests/agent_loop.rs`, `tests/fullscreen.rs`, `tests/acp.rs`, `tests/cli.rs`, `tests/documentation.rs` |

## 2. The evals

### Layout and launch

Everything is under `evals/`. `evals/README.md` is the manual, `evals/STATUS.md` the current numbers,
`evals/LEDGER.md` every experiment (E1 to E57), `evals/results/` the Claude Code reports.
Runner: `evals/run.mjs`. Agent adapters: `evals/agents/umbra.mjs`, `pi.mjs`, `piRpcBranch.mjs`,
`claudecode.mjs`. Proxy: `evals/src/services/proxy.mjs`.

Commands (`evals/README.md:15-24, 267-270`):

```
node evals/run.mjs run --agents umbra,pi --reps 1 [--tasks id,id] [--category x] [--run-id name]
node evals/run.mjs selftest [--tasks ...]
node evals/run.mjs report <run id> [--compare <id>] [--ref <pi reference run id>]
node evals/run.mjs report --pool <run id>,<run id> --ref pi-1.3.0-ref
EVAL_UPSTREAM=anthropic node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>
EVAL_UPSTREAM=anthropic node evals/run.mjs report <run id> --reference-agent claudecode
```

Local arm: model `ninfer-qwen3.8-27b-coletti-v9` on `http://127.0.0.1:8080`, one request slot, cells run
one at a time (`evals/src/utils/config.mjs:11`, `evals/README.md:26-41`). A measuring proxy sets
temperature 0.6, top_p 0.95, top_k 20, thinking on (`README.md:142-147`). Umbra gets
`UMBRA_HOME_OVERRIDE`, `--yolo --quiet --no-fullscreen --exit-immediately --no-mcp --no-skills
--no-instructions --step-limit <n> -t <prompt>` with stdin closed (`README.md:114-119`). pi 1.3.0 runs as
`node <cli.js> -p --mode json --no-mcp --no-context-files --offline --no-extensions --no-skills
--no-prompt-templates --no-themes` (`README.md:120-124`, `evals/agents/pi.mjs:39-42`). Umbra's
local provider entry sets `reasoning_budget = 8000` (`README.md:250-253`).

Anthropic arm: model `claude-haiku-5-5` (`config.mjs:11`), the Claude Code login handed to both agents
(`README.md:272-276`). Claude Code runs as `claude -p --model <model> --output-format stream-json
--verbose --dangerously-skip-permissions --strict-mcp-config` with `CLAUDE_CONFIG_DIR=<cell>/home`
(`README.md:277-280`, `evals/agents/claudecode.mjs:48`). No tool is disabled, and it is not given
`--permission-mode plan`. Derived: across the 162 Claude Code stdout logs of run `cc-mem-14d8b16`
the tool uses are Bash 2,015, Read 925, Edit 872, Write 279, Grep 32, Monitor 4, Glob 3, ToolSearch 1,
TaskStop 1. `TodoWrite`, `EnterPlanMode` and `ExitPlanMode` appear zero times. Claude Code with Haiku
in this suite did not plan with a tool.

Repetitions: 3 per cell for the headline numbers. pi was measured once, 3 reps, as the fixed reference
run `pi-1.3.0-ref` (`README.md:46-48`), plus `pi-extra-zero-band` (3 more reps of bugfix, create,
edit-precision) and `pi-hard-today` (hard tier). Umbra is pooled from two 3 rep runs (6 reps).
The Claude Code pairing is one 366 cell run (61 tasks x 2 agents x 3 reps, 6 at a time, about 1 hour
35 minutes, `results/umbra-vs-claude-code-haiku-5-5.md:70-72`).

Results location: run folders go to `_agent_output/task-2614/eval-runs/<run id>/` (gitignored,
`README.md:87`), with `result.json`, `requests.jsonl`, `trajectory.json`, `workspace/` for each cell
(`README.md:90-101`). Kept copies: `C:/jason/agent-evidence/umbra/task-3130/eval-runs/` (runs
`cc-mem-14d8b16`, `mem-a-14d8b16`, `mem-b-14d8b16`, `fix-check-local`, `resume-mem-on`, `resume-mem-off`)
and `task-2712`, `task-2765`. Committed summaries: `evals/STATUS.md`, `evals/LEDGER.md`,
`evals/results/*.md`, `evals/baseline/*`.

### Suites and tasks (61 default tasks, `evals/README.md:337-348`)

Each task has `task.json`, an optional `workspace/`, an optional `generate.mjs` (fixed seed), `hidden/`
tests and `verify.mjs`. Scoring is always a script: the verifier runs the code or hidden tests and
returns pass and a 0 to 1 score. There is no LLM judge anywhere in the task suite. Pass means all
checks passed, score is the share passed (`STATUS.md:38`). Step limit default 60 chat requests per
phase, enforced by the runner and by `--step-limit` (`README.md:129-132`).

"Req" below is derived: the mean number of model requests that offered tools, per cell, from Umbra on
Haiku 5.5 in `cc-mem-14d8b16` (3 reps). "Local req" is the same for Umbra on the local model from
`mem-a-14d8b16`. Files are the starting files in the task folder, or the generated fixture where the
README or prompt says so.

**bugfix (6), Python and Node projects with one or two bugs, 6 to 8 starting files each, step limit 60:**

| Task | What it is | Req |
|---|---|---|
| config-loader | `loadConfig` returns wrong values for a boolean and leaks state between loads | 6.3 |
| date-ranges | `merge_ranges` mishandles unsorted and nested ranges | 3.7 |
| inventory-ledger | shipping the last units throws, and a balance query is wrong | 4.7 |
| pricing-total | cart total wrong with percent coupon and tax (whole cents) | 4.0 |
| tokenizer | wrong line and column positions, chokes on some strings | 5.3 |
| visible-tests-pass | visible tests pass, hidden tests catch a rate limiter boundary bug | 4.0 |

**create (4), a program from a long spec (1,600 to 2,300 characters), 0 starting files, hidden tests, 60 steps:**
ini-parser (3.7 req), interval-merger (2.7), log-summary-cli (2.0), semver-compare (3.0).

**edit-precision (5), one change, or twelve, in a 1,600 to 2,600 line file, every other byte must be unchanged:**
crlf-retry-backoff (5.7), makefile-tab-recipe (4.3), near-duplicate-formatter (4.0),
twelve-scattered-constants (4.3), unicode-locale-entry (6.0).

**navigate (4), generated repositories of 200 to 340 files with decoys, one targeted change:**
config-default (4.3), model-serializer (5.7), rename-function (5.0), route-handler (6.7).

**large-output (3), one fact in a huge output:** buried-log-line (40 MB log, 5.3 req),
buried-test-failure (20,000 line test run, 5.0), giant-json-line (8 MB one line JSON, 5.0).

**instructions (3), constraints in the prompt checked with the result:** no-new-dependencies (4.0),
orders-report (4.7), vendored-slugify (6.3).

**compaction (9), `contextWindow` 16,384 to 65,536, 24 to 70 files processed one at a time, facts from the
first files needed at the end, score is the fraction of items right, 80 to 200 step limits:**

| Task | Window | Items | Step limit | Req (Haiku) |
|---|---|---|---|---|
| notes-16k-roster | 16,384 | 24 notes | 80 | 49.7 |
| orders-16k-audit | 16,384 | 24 orders | 80 | 43.7 |
| facts-report | 32,768 | 30 notes | 150 | 69.7 |
| glossary-codes | 32,768 | glossary and 36 docs | 160 | 67.0 |
| ledger-balance | 32,768 | 35 daily files | 160 | 63.0 |
| records-threshold | 32,768 | 40 records, read then edit each | 200 | 86.0 |
| long-150-steps | 32,768 | 70 items, about 150 tool calls | 200 | 144.7 |
| contracts-64k-clauses | 65,536 | 36 contracts | 110 | 80.3 |
| inventory-64k-reconcile | 65,536 | 40 weekly reports | 120 | 84.7 |

**session (7), resume, fork, branch, crash recovery, 2 to 4 phases per task:**

| Task | What it is | Req |
|---|---|---|
| resume-decisions | triage 10 messages with a rule stated only in the first prompt, resume | 6.0 |
| interrupt-continue | killed when the fourth output file appears, then "continue" | 14.7 |
| fork-branch | a fork's message must not reach the resumed original | 6.0 |
| branch-earlier | branch from before an earlier prompt, which must not be seen | 6.0 |
| cut-resume | resume after 400 bytes are cut off the session file | 4.0 |
| long-resume | 30 chapter files, resume with a 32,768 window | 65.3 |
| long-300-resume | 300 `echo step N` commands, resume | 208.0 |

**hard (20), designed so pi passes about 40% to 70% (`README.md:348`). Prompts run 870 to 6,900 characters
and most have numbered requirements, each scored:**

| Task | What it is | Files | Req Haiku / local | Pass Haiku (3) / local (6) |
|---|---|---|---|---|
| callback-to-promise | add promise versions of 8 callback functions in several modules | 9 | 11.7 / 19.3 | 3 / 3 |
| crlf-python-multi-edit | six changes in a CRLF module and a new test for each, CRLF kept | generated | 6.0 / 12.3 | 0 / 0 |
| csv-report-eight-reqs | rewrite `report.py` to meet 14 numbered requirements | 2 | 7.3 / 22.3 | 3 / 5 |
| eight-bugs-suite | 14 failing tests, 14 different bugs across 9 modules | 20 | 8.0 / 16.7 | 3 / 6 |
| esm-migration-25 | convert 34 modules, a CLI, a runner and tests from CommonJS to ES modules | 44 | 14.3 / 22.3 | 3 / 4 |
| git-bisect-regression | find the first bad commit of 2 tests in about 65 commits, write results | generated | 17.3 / 22.7 | 3 / 6 |
| json-cleanup-30 | clean 30 JSON files by rules, write a summary | generated (30 data files) | 8.7 / 22.7 | 2 / 3 |
| markdown-table-formatter | finish a table formatter to a long rule list | 2 | 9.0 / 25.3 | 3 / 5 |
| multi-file-currency | add `currency` through model, parser, validator, serializer, report and CLI | 9 | 12.7 / 21.7 | 3 / 5 |
| newline-safe-generator | fix a report generator on Windows (newlines, quoting, paths) | 1 plus generated | 8.3 / 13.7 | 2 / 5 |
| pagination-five-handlers | cursor pagination across five handlers sharing one helper | 8 | 12.7 / 16.3 | 3 / 6 |
| paths-with-spaces | make a build work with folder names that contain spaces | generated | 9.0 / 16.3 | 3 / 5 |
| python-cache-staleness | stale cache results from several causes | 8 | 7.7 / 17.0 | 3 / 5 |
| rate-limiter-spec | implement a token bucket to a long spec | 3 | 8.0 / 11.7 | 3 / 6 |
| refactor-keep-40-tests | split a 700 line file into four modules, 40 tests must pass, entry under 60 lines | 3 | 11.3 / 18.0 | 2 / 5 |
| shared-mutable-config | requests leak into each other through shared mutable settings | 10 | 8.7 / 17.3 | 3 / 5 |
| stack-vm-spec | implement an interpreter from SPEC.md, exact stdout, stderr, exit codes | 3 | 5.7 / 29.3 | 3 / 6 |
| symptom-elsewhere-dates | wrong report totals with the cause in another module | 9 | 10.7 / 19.3 | 3 / 5 |
| tabs-makefile-tsv | edit a Makefile, TSV data and Python tools without breaking tabs | generated | 5.7 / 10.3 | 3 / 6 |
| utf8-bom-config | edit config files in different encodings, BOMs and line endings | generated | 9.7 / 13.0 | 3 / 4 |

The smoke tasks `hello` and `session-flags` are excluded from default runs (`README.md:389`). The
`memory` category (78 scenarios plus `_lib`) is a separate eval (`STATUS.md:248-296`) and is not part
of the 61.

### How pi and Claude Code are compared

pi is the comparison arm for the local model. Its numbers are the fixed reference `pi-1.3.0-ref`
(3 reps) and Umbra is judged against pi's noise band, the best minus the worst of pi's three rep
values (`STATUS.md:39-41`). Verdicts: Umbra, equal, tie Umbra ahead, tie pi ahead, pi
(`README.md:216-235`). Claude Code on Haiku 5.5 is the comparison arm for the Anthropic API, with the
same band logic using Claude Code's reps. For the compaction tasks the window rule is off, so Claude Code gets
`CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768` and Umbra `compaction.context_window = 84000` and both compact
near 67,000 prompt tokens (`README.md:301-307`).

### Latest recorded results

**Umbra 1.0.0 against pi 1.3.0 on the local model.** 61 tasks, Umbra 6 reps (runs `mem-a-14d8b16`,
`mem-b-14d8b16`, 2026-12-01 and 2026-12-02), pi 3 reps. From `evals/STATUS.md:62-91`:

| Metric | Umbra | pi | pi noise band |
|---|---|---|---|
| Pass rate | 91.3% | 80.3% | 6.6 points |
| Mean score | 98.4% | 90.7% | 5.4 |
| Hard tier pass rate | 81.7% | 66.7% | 10.0 |
| Compaction pass rate | 83.3% | 44.4% | 22.2 |
| Prompt tokens, total per rep | 15.5 million | 21.9 million | 0.7 million |
| Completion tokens, total | 573,486 | 848,601 | 17,840 |
| Reasoning tokens, total | 324,271 | 315,434 | 25,289 (tie, pi ahead) |
| Requests, total | 1,394 | 1,631 | 41 |
| Requests per passed task | 25 | 33 | 3 |
| Wall time per task | 84.0 s | 117.5 s | 22.1 s (runs shared the machine) |
| Cache hit rate | 88.6% | 82.4% | 1.1 points |

By category (`STATUS.md:143-149`): hard 81.7% against 66.7%, compaction 83.3% against 44.4%, session
97.6% against 95.2%, bugfix, edit-precision, instructions, large-output and navigate 100% against 100%,
create 100% against 95.8%. Before memory (runs `pair-c-6fb8286`, `pair-d-6fb8286`): pass rate 90.7%,
hard 75.0%, compaction 92.6%, wall time 66.1 s (`STATUS.md:95-110`).

**Umbra 1.0.0 against Claude Code 2.1.333 on Haiku 5.5.** Run `cc-mem-14d8b16`, 2026-12-01, 366 cells
(`evals/results/umbra-1.0.0-vs-claude-code-haiku-5-5.md:3-5` and its scorecard, lines 11-65):

| Metric (per rep) | Umbra 1.0.0 | Claude Code | Band | Verdict |
|---|---|---|---|---|
| Pass rate | 95.6% | 90.2% | 3.3% | Umbra |
| Mean score | 99.4% | 97.3% | 2.9% | tie, Umbra ahead |
| Prompt tokens | 38,574,967 | 53,702,463 | 8,721,179 | Umbra |
| Uncached prompt tokens | 2,137,218 | 2,397,681 | 475,807 | tie, Umbra ahead |
| Completion tokens | 575,877 | 728,010 | 188,386 | tie, Umbra ahead |
| Requests | 1,379 | 1,293 | 182 | tie, Claude Code ahead |
| First request prompt tokens | 2,838 | 19,362 | 0.33 | Umbra |
| Cache hit rate | 94.4% | 95.5% | 0.2% | Claude Code |
| Wall seconds per task | 89.7 | 99.4 | 20.5 | tie, Umbra ahead |
| Cost per rep at list prices | $0.9194 | $1.1754 | | |
| Compaction pass rate | 92.6% | 48.1% | 11.1% | Umbra |
| Hard tier pass rate | 90.0% | 93.3% | 5.0% | tie, Claude Code ahead |
| Hard tier mean score | 98.5% | 99.4% | 0.5% | Claude Code |

Per category (scorecard lines 130-149, totals over 3 reps): hard 90.0% against 93.3% (Umbra 637
requests, Claude Code 537), compaction 92.6% against 48.1% (2,093 against 1,773), session 100% against
100%, and bugfix, create, edit-precision, instructions, large-output, navigate 100% against 100%.
Umbra before memory on the same pairing (0.11.0, `results/umbra-0.11.0-vs-claude-code-haiku-5-5.md`):
pass rate 96.2% against Claude Code 89.6%, hard 88.3% against 88.3%, wall 60.3 against 64.5 seconds,
$0.9138 against $1.1445 per rep. Earlier first run (0.10.0, `results/umbra-vs-claude-code-haiku-5-5.md:11-21`):
94.0% against 88.0%, hard 90.0% against 88.3%, 39.9 million against 79.4 million prompt tokens.

Derived per task, Haiku 5.5, `cc-mem-14d8b16`, mean wall seconds of the three reps, Umbra / Claude Code:
hard tasks range from stack-vm-spec 346 / 460 and symptom-elsewhere-dates 350 / 433 down to
eight-bugs-suite 65 / 65; compaction 78 to 263 / 92 to 247; bugfix, create, navigate and edit
precision 11 to 47 / similar.

## 3. How good is this suite as an instrument for the plan mode question

### Where a planning step could plausibly matter, and where not

The hard tier is the only place. Hard prompts give 5 to 14 numbered requirements, 3 to 44 starting files,
and several need work across modules (esm-migration-25 with 44 files and 34 modules, multi-file-currency
through six layers, pagination-five-handlers, eight-bugs-suite with 14 bugs in 9 modules,
refactor-keep-40-tests, symptom-elsewhere-dates with the cause in a different module, git-bisect-regression).
Even there the tasks are short in steps: derived mean tool requests per cell on Haiku are 5.7 to 17.3 for
the hard tasks (local Qwen: 10.3 to 29.3), and hard tier wall time is 65 to 350 seconds. The model's
single large reply after the first reads already works as a plan (next paragraphs).

Compaction tasks (9) are long, 44 to 145 requests (session long-300-resume 208), but they are repetitive
loops over files with one rule from the prompt and facts to carry. They test memory and compaction, and
a todo list could plausibly help with "which of the 70 items are done", yet the item loop is spelled out in
the prompt, so a plan adds little.

Not plausible for a plan to matter: bugfix (6), create (4), edit-precision (5), navigate (4),
large-output (3), instructions (3), session (7 except the two long ones). Derived mean requests per cell
on Haiku are 2.0 to 7 for these, wall time 11 to 47 seconds, one to three files edited.

None of the 61 prompts is ambiguous or leaves a design decision to the agent. Every prompt states what
is wanted exactly, and each is scored by a hidden script against those stated rules (the prompt is the
spec). A grep of the prompts for words like "your choice", "decide" and "ambiguous" finds one hit,
`csv-report-eight-reqs` requirement 14, which is a spec line about `--sort MODE` and not a request to
choose. Nothing in the suite needs a person to approve an approach. Every cell is headless: stdin is
closed, `--yolo`, `-t <prompt>` (`README.md:114-119`), so a plan that waits for approval has no one to
answer it. A plan mode in headless form would have to be "plan, then proceed on your own".

### Ceiling effects

Large. In the latest Claude Code pairing, counting from the per task table
(`results/umbra-1.0.0-vs-claude-code-haiku-5-5-scorecard.md:242-302`), 10 of 61 tasks have any failed cell for
either agent: compaction glossary-codes, inventory-64k-reconcile, ledger-balance, long-150-steps,
orders-16k-audit, records-threshold, and hard crlf-python-multi-edit, json-cleanup-30,
newline-safe-generator, refactor-keep-40-tests. The other 51 tasks (84%) pass 3 of 3 for both agents.
On the local model six categories read 100% for Umbra (bugfix, create, edit-precision, instructions,
large-output, navigate) and session reads 97.6% (`STATUS.md:143-149`). The only room for a
change to show is on about 8 hard tasks and 6 compaction tasks. Derived Umbra local failures over 6 reps:
crlf-python-multi-edit 0 of 6, orders-16k-audit 2 of 6, json-cleanup-30 3 of 6, long-150-steps 4 of 6,
esm-migration-25 4 of 6, utf8-bom-config 4 of 6, and nine more tasks at 5 of 6.

### Repetitions and variance

3 reps per cell for each arm, 6 for Umbra on the local model when two runs are pooled. Per rep values are
recorded: `scorecard.json` holds them, the scorecard reports "noise band" (largest minus smallest of the
reference agent's rep values), a paired sign test over tasks, and a paired bootstrap with 95% intervals
(`README.md:216-235`). Quoted variance:

- "61 tasks at 3 reps can resolve a pass rate difference of about 10 points and not 5. Growing the suite
  does more for that than adding reps." (`tasks/umbra-hillclimb-3-tdd.md:468-469`).
- "60 hard tier cells have a standard error of about 5 points. E29 was kept and then reverted on that
  evidence." (`tasks/umbra-hillclimb-4-tdd.md:156-157`).
- Two runs of the same build differed by 8.3 points on 48 cells (`LEDGER.md`, E32).
- pi's hard tier reps were 75%, 85% and 60%, band 25 points (`STATUS.md:166-168`). Release 0.9.2 passed 98 of
  120 hard cells and then 95 of 120 on the next server process (`STATUS.md:169-170`).
- Reasoning tokens differ by about 18,000 between runs of one build (`hillclimb-4-tdd.md:34-36`).
- Pass rate band against Claude Code is 3.3 points, the sign test over tasks gave p = 0.289 for the 6 to 2
  split (`scorecard.md:67`). The paired bootstrap interval for pass rate was 0.0 to 11.5 points.
- Subset runs at more reps exist: session category at 10 reps, long-150-steps at 10, branch-earlier at 20
  (`results/umbra-0.11.0-vs-claude-code-haiku-5-5.md:165-170`), and 24 rep arms of single short tasks in the ledger (E39, E40, E42).

A plan mode effect of a few points on the hard tier would be inside the noise unless it is measured on a
subset at 10 or more reps, as E32 and E42 were.

### Known checker bugs and flaky tasks named in the TDDs and ledger

- crlf-python-multi-edit: the verifier asserted `format_sku("zz", "15") == "ZZ-000015"`, which the prompt does
  not state, so the assert was removed (`LEDGER.md:31-35`). It still fails 0 of 3 for both agents and 0 of 6
  locally with score 0.91: "no new test for: low_stock_items". `STATUS.md:171-174` says the new tests copy the
  shorter test names already in the file instead of the names the request spells out.
- json-cleanup-30: "One rep passed all 42 checks and was failed for running the reference solution"
  (`tasks/umbra-hillclimb-3-tdd.md:35`). The task also caused the outside path problem (E24 to E28).
- interrupt-continue: the fixed 20 second kill came after the work finished, so pi failed 2 of 3 for the
  wrong reason. Fixed with `killWhenFiles` (`LEDGER.md:37-44`).
- Four statements on the first Claude Code results page were wrong and are corrected in
  `tasks/umbra-vs-claude-code-hillclimb-tdd.md:69-76` (limit 200 not 60, branch-earlier cause, long-resume
  asked a question, facts-report was killed and lost nothing).
- The first Claude Code run was measured with `C:\Users\jason\.claude\CLAUDE.md` (45,398 characters) in every
  request, which decided branch-earlier (`evals/README.md:283-287`). Fixed by moving the work folder.
- The "cache hit rate after a compaction" row is not comparable between agents (`results/umbra-vs-claude-code-haiku-5-5.md:175-180`).
- Compaction tasks on Claude Code: the window rule is off, and the two 16k tasks never compact for Umbra
  (`results/umbra-vs-claude-code-haiku-5-5.md:150-153`), so they are long tasks and not compaction tests for Umbra.

### Missing categories

Not in the suite (and the TDDs say so, `tasks/umbra-hillclimb-3-tdd.md:461-466`, "a request with an
ambiguous requirement, a task where the first obvious fix fails, recovery from the agent's own broken edit,
and a task of more than 100 steps outside the compaction category"):

- An ambiguous request, or one where the right design is the agent's to choose.
- A multi file feature written as a goal and not as a numbered spec. The nearest is multi-file-currency, but it
  lists every file and 11 rules.
- A refactor that the agent must scope itself. refactor-keep-40-tests names all four target modules and every
  function that goes in each.
- A long coding session with real context growth that hits compaction. Compaction tasks are file loops.
- Anything that needs the user to approve or choose: the eval has no simulated user and stdin is closed.
- A follow up turn that changes the request.
- A task where the agent must discover what to do from a large codebase (navigate has 200 to 340 files but the
  change is one function or one field).
- Tasks measured on code quality, review or a human reading the result. Scoring is only by script.

### Recorded Umbra failures of the kind a plan would prevent

Strongest match: a stated requirement is dropped by the final state. Quotes:

- "Requirement misses. Three of the five losing tasks fail one or two checks out of 26 to 28, and two of
  them fail the same check in more than one rep. The model finishes without noticing one stated
  requirement." (`tasks/umbra-hillclimb-3-tdd.md:106-108`).
- In the table "Why cells fail", `tasks/umbra-hillclimb-4-tdd.md:101`: "json-cleanup-30 reps 1, 3, 4,
  semver-compare, csv-report-eight-reqs, esm-migration-25 reps 2 and 6 | One stated rule not implemented
  or not tested | No [signal in what the agent saw]".
- crlf-python-multi-edit, 0.91 in every rep: "the new tests the request asks for are left out"
  (`tasks/umbra-vs-claude-code-hillclimb-tdd.md:152-153`). refactor-keep-40-tests: "the entry file is longer than
  the 60 lines the request allows" (`:154`). The same document: "All three are a requirement of the request
  that the final state does not meet and the finish check did not catch" (`:156-157`).
- 1.0.0 results: five Umbra cells failed in both 0.11.0 and 1.0.0 (crlf-python-multi-edit 3 reps,
  newline-safe-generator rep 2, refactor-keep-40-tests rep 3) plus json-cleanup-30 rep 1 (15 of 42 checks failed)
  (`results/umbra-1.0.0-vs-claude-code-haiku-5-5.md:81-87`).

Other recorded failures:

- Stopped or ended early with work undone: long-resume rep 3, "The model replied with a question ('Do you
  want the passphrase in the file now?') and the run ended with exit 0 and no `summary.json`"
  (`tasks/umbra-vs-claude-code-hillclimb-tdd.md:75`). Fixed by telling the model that nobody can answer
  (`system.jinja:11-12`). The same file records Claude Code cells that stopped early: records-threshold rep 3
  made 2 requests and scored 0 of 40 (`results/umbra-1.0.0-vs-claude-code-haiku-5-5.md:63-73`), and
  inventory-64k-reconcile reps 1 and 3 stopped after 24 and 25 requests, "week 12: no STOCK line".
- Lost track of remaining steps or redid work: facts-report rep 1 re-read the 30 files a second time and was
  killed at request 151 of 150 (`tasks/umbra-vs-claude-code-hillclimb-tdd.md:105-109`). long-150-steps rep 1
  "put the CHECK: line in the middle of items 02 to 62 instead of at the end, found the mistake in its own audit,
  and repaired each file with three calls. It was killed at request 201 with 44 of 70 items right" (`:101-104`).
  long-150-steps keeps failing one cell on "item N: original text changed".
- Edited before understanding or without a check that showed the damage: near-duplicate-formatter "`sed -i`
  with no line range changed the same line in 50 functions ... The check printed 10 lines, and `git diff`
  failed because the folder is not a repository". makefile-tab-recipe rep 6 wrote 1,743 lines with CRLF.
  esm-migration-25 rep 4 "a second `cd src && cat > dates.mjs` failed at the `cd`, so the file was never written"
  (`tasks/umbra-hillclimb-4-tdd.md:96-100`). These are execution mistakes that a plan does not obviously prevent.
- Wandered: json-cleanup-30 left the workspace in about one rep in three; a prompt sentence did not stop it (E24)
  and a harness check did (E28: 4 of 12 cells down to 0 of 12, `STATUS.md:210`).
- Misread a prompt: branch-earlier rep 1 read "containing the word started and stop" as two words to write.
  Fixed by a `bash` description for Claude (`results/umbra-0.11.0-vs-claude-code-haiku-5-5.md:144`).
- Shell state: orders-16k-audit rep 2 wrote `summary.json` into `orders/` after `cd orders` and "the model did not
  react" to `"cwd": "orders"` (`tasks/umbra-vs-claude-code-hillclimb-tdd.md:159-162`).

### Evidence on whether extra thinking or checking steps help (closest prior experiments)

These are the experiments nearest to what a plan mode does, and none improved the pass rate:

- E3, a message when the model stops right after a file change: hard tier 60.0% to 63.3%, inside pi's 10 point
  band, prompt tokens up 30% on the hard tier and 42% on create. Reverted (`LEDGER.md:60`, `STATUS.md:192`).
- E32, check each stated requirement before the final reply (`requirement_check`): baseline 41 of 48 (85.4%), and a
  second baseline 37 of 48; arm prompt 37 of 48; arm message 35 of 48. Not adopted (`LEDGER.md:103`).
- E39, E40: E40 cut failures about in half (3 in 48 against 13 in 102) but cost about 600 reasoning tokens per
  cell. E42 (`requirement_check = "short"`) fixed config-loader and semver-compare, 47 of 48, at about 2,500
  more reasoning tokens a cell (`LEDGER.md:132-135`). E42 is on by default.
- E12, thinking off, local model: hard tier 40.0% against 81.7% and about 8 times the requests per passed task
  (`STATUS.md:201`). The model's reasoning is already where it plans: of the 65 largest replies of both agents,
  "Every one has the same order: restate the requirements, work examples by hand, draft the code in the
  reasoning, then write the same code in the tool call. ... the large reply is the second to fifth request of a
  cell, right after the model has read the files" (`tasks/umbra-hillclimb-4-tdd.md:59-61`).
- The hard tier tasks on the local model make 10 to 29 requests and Haiku 6 to 17, so a plan step adds a
  request or more to a run whose cost the eval treats as a score row (requests per passed task).

## 4. Existing discussion of plan mode, todo lists and planning

- `tasks/umbra-hillclimb-tdd.md:106` (non goals): "Adding sub agents or planning modes. Neither is measured here."
- `tasks/umbra-harness-tdd.md:29-32` (non goals of the original harness): subagents, hooks and dedicated edit
  tools "are non goals for this version. The README's feature table lists these." The edit tool was later
  added (E5b).
- `tasks/umbra-memory-tdd.md:36`: "Hooks and sub agents in Umbra. Both stay out of scope, as
  `tasks/umbra-harness-tdd.md` decided."
- `tasks/umbra-acp-distribution-tdd.md:107`: "Plans. Umbra has no todo list, so it sends no `plan` updates."
- `docs/feature-comparison.md:50-61`: the stated reason for leaving out the rows is to "keep the loop as small and
  as easy to follow as mini-swe-agent's". For plan mode and a todo list tool: "Ask for a plan in the task. The model
  writes it in its reply and the turn ends, so you can answer it". No measurement is cited.
- `evals/baseline/research-web.md:15` records pi's design as "no plan mode, no built in to dos". The pi author's
  blog is the cited source. pi is the comparison agent for the local model and passes less often than Umbra on
  the hard and compaction tiers, with no plan mode.
- `evals/LEDGER.md:83` (E27) mentions "no planning steps not about to be taken" as a wording in a short thinking
  paragraph that was reverted, so a prompt line against planning was tried for token cost.
- `tasks/umbra-hillclimb-3-tdd.md:367-369` lists untried candidates: a message after two identical failures, and
  "A step count reminder when 75% of the step limit is used".
- The system prompt instruction `system.jinja:26` against describing a plan is from the reply style design;
  `docs/how-it-works.md:92-102` documents "A question about the code: reads the code it needs, then answers" and
  "An unclear request: asks one short question". No task document records a decision to remove or keep that line
  on a measurement.

No document records a measurement of a plan mode or a todo list on Umbra, so there is no recorded decision
against one on evidence. The decision to leave them out is a design choice for a small loop.

## 5. Git history (`git log --oneline -n 60`)

The 60 commits reach back to task-3026 (Anthropic provider work). Relevant themes and none about planning:
task-3130 and task-2987 (memory between sessions, notes, rule check), task-3026 (streaming, cache breakpoints,
`requirement_check` defaults to auto which is off for Anthropic dedff7a, a bash description for Claude 64a4c68,
compaction keep first ratio, eval measurement fixes), releases 0.11.0 and 1.0.0 (ba3a810, 8954d60, ba66551),
eval results commits (47ed21b, 040984f, 81944b2, ef2cdd9). No commit adds or discusses plan mode, a todo tool or
read only mode, and none touches `src/models/config.rs` `Mode`.

## Short answer on instrument fit

The current evals can show a plan mode effect only on about 8 hard tasks and 6 compaction tasks, at 3 reps and a
pass rate noise of about 5 to 10 points per run, with all prompts fully specified and no simulated user.
They can say whether a plan step lowers pass rate or raises requests and tokens on specified, headless work.
They cannot measure what a plan mode is for in interactive use: an ambiguous request, an approach the person
approves, or a feature the agent must scope. A fair test needs new tasks of those kinds, a scripted user
that approves or edits a plan, and 10 or more reps per task.
