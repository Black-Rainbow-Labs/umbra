# Umbra against pi: where we stand

This page explains what the eval suite measures, how Umbra compares with pi today, and what is
left to do. The numbers are from 2026-12-02, Umbra 1.0.0 with memory on. The run by run record of every experiment is
[LEDGER.md](LEDGER.md), and how to run the suite is in [README.md](README.md).

## What the evals are

The suite gives two terminal coding agents the same 61 tasks and checks the result of each one
with a hidden verifier the agent never sees.

- **Umbra** is this repository's agent.
- **pi** (1.3.0, run exactly as shipped) is the agent we compare against.
- **The model** is the same for both: a local Qwen model, `ninfer-qwen3.8-27b-coletti-v9`, served
  on port 8080 with one request slot.
- **A measuring proxy** sits between each agent and the model. Every token count and every timing
  in this page comes from the model server's own responses, and the proxy gives both agents the
  same sampling settings (temperature 0.6, top_p 0.95, top_k 20, thinking on).
- **Each task runs 3 times** for each agent, one task at a time, because the model has one slot.
  A machine wide lock stops two eval runs from sharing the model.

### The task categories

| Category | Tasks | What it tests |
|---|---|---|
| hard | 20 | Long multi part tasks that pi passes about 70% of the time: specs with many requirements, migrations, bugs whose cause is far from the symptom |
| compaction | 9 | Work too long to fit in the context window, so the agent has to compact its history and keep going |
| session | 7 | Resume, fork, branch from an earlier message, resume after a crash, resume a 300 step session |
| bugfix | 6 | Find and fix a bug from a failing test |
| edit-precision | 5 | Edit files without touching bytes outside the change: CRLF endings, BOMs, tabs, non ASCII text |
| navigate | 4 | Find things in a code base |
| create | 4 | Write a small program from a description |
| large-output | 3 | Commands that print far more output than the context can hold |
| instructions | 3 | Follow precise output instructions |

### How a result is judged

- **Pass** means the verifier's checks all passed. **Score** is the share of checks passed.
- **pi's noise band** for a metric is the gap between pi's best and worst of its 3 reps. A
  difference smaller than that band is counted as a tie, because pi alone varies that much.
- An Umbra change is kept only if its target metric improves by more than the noise band and no
  other metric gets worse by more than its band. Otherwise it is reverted.
- Each row gets one of five verdicts: Umbra, tie with Umbra ahead, equal, tie with pi ahead, or
  pi. A row is "behind pi" when its verdict is pi or tie with pi ahead.
- **The goal** is two full 3 rep runs of the same build, and the two pooled, with no row behind
  pi. A tie counts as at pi's level.

## Where Umbra stands

These numbers are from two full 3 rep runs of all 61 tasks on 2026-12-01 and 2026-12-02, pooled as
6 Umbra reps against pi's 3 (runs `mem-a-14d8b16` and `mem-b-14d8b16`, Umbra 1.0.0 with memory between
sessions on by default). The build is commit 14d8b16, which is 1.0.0 without the version number change
and without the fix for a session started from another session's command (see the session rows
below). pi is the reference run `pi-1.3.0-ref`. Every cell starts from an empty home folder, so the
memory store is empty when each task starts, and a memory block reaches the model only in the session
tasks that resume or branch. The notes request at the end of each session runs on every task.

The runs before memory, `pair-c-6fb8286` and `pair-d-6fb8286` (2026-11-26 and 2026-11-27, the build
release 0.10.0 sends the same requests as), are in the "Before memory" column. The runs with memory on
shared the machine with the Claude Code comparison for their first hours, so the time rows are slower.

### Head to head

| Metric | Umbra | pi | pi noise band | Better |
|---|---|---|---|---|
| Pass rate | 91.3% | 80.3% | 6.6 points | Umbra |
| Mean score | 98.4% | 90.7% | 5.4 points | Umbra |
| Hard tier pass rate | 81.7% | 66.7% | 10.0 points | Umbra |
| Hard tier mean score | 96.9% | 82.0% | 10.0 points | Umbra |
| Compaction pass rate | 83.3% | 44.4% | 22.2 points | Umbra |
| Compaction mean score | 96.2% | 77.7% | 16.9 points | Umbra |
| Prompt tokens, total | 15.5 million | 21.9 million | 0.7 million | Umbra, 29.1% fewer |
| Uncached prompt tokens, total | 1,755,461 | 3,863,170 | 133,361 | Umbra, 54.6% fewer |
| Completion tokens, total | 573,486 | 848,601 | 17,840 | Umbra, 32.4% fewer |
| Reasoning tokens, total | 324,271 | 315,434 | 25,289 | tie, pi ahead |
| Reasoning tokens per passed task | 5,834 | 6,440 | 452 | Umbra, 9.4% fewer |
| Requests, total | 1,394 | 1,631 | 41 | Umbra, 14.5% fewer |
| Prompt tokens per passed task | 279,945 | 447,300 | 22,849 | Umbra, 37.4% fewer |
| Uncached prompt tokens per passed task | 31,558 | 78,944 | 7,646 | Umbra, 60.0% fewer |
| Completion tokens per passed task | 10,317 | 17,343 | 1,780 | Umbra, 40.5% fewer |
| Requests per passed task | 25 | 33 | 3 | Umbra, 24.7% fewer |
| First request size (fixed overhead) | 2,027 tokens | 2,154 tokens | 0 | Umbra, 5.9% smaller |
| Prompt cache hit rate | 88.6% | 82.4% | 1.1 points | Umbra |
| Wall time per task | 84.0 s | 117.5 s | 22.1 s | Umbra, 40% faster |
| Time to the first reply text | 806 ms | 1,095 ms | 27 ms | Umbra, 36% faster |
| Total model seconds | 4,288 | 6,092 | 130 | Umbra, 42% faster |
| Cache hit rate just after a compaction | 72.4% | 32.4% | 1.7 points | Umbra |
| Peak prompt tokens on window tasks | 46,416 | 48,212 | 1,294 | Umbra |
| Startup when resuming a long session | 110 ms | 498 ms | 248 ms | Umbra |
| Session store bytes per step | 6,668 | 1,094 | 29 | pi, 509.6% more |
| Replies that reached the output limit | 0 | 6 | 2 | Umbra |

### Before memory and with memory on

| Metric | Before memory | Memory on | Change |
|---|---|---|---|
| Pass rate | 90.7% | 91.3% | rose 0.6 points |
| Mean score | 98.6% | 98.4% | fell 0.2 points |
| Hard tier pass rate | 75.0% | 81.7% | rose 6.7 points, verdict tie to Umbra |
| Compaction pass rate | 92.6% | 83.3% | fell 9.3 points |
| Prompt tokens, total | 16.5 million | 15.5 million | fell 5.6% |
| Uncached prompt tokens, total | 1,632,876 | 1,755,461 | rose 7.5% |
| Completion tokens, total | 542,194 | 573,486 | rose 5.8% |
| Reasoning tokens, total | 287,511 | 324,271 | rose 12.8%, verdict Umbra to tie with pi ahead |
| Requests, total | 1,372 | 1,394 | rose 1.6% |
| Prompt cache hit rate | 90.0% | 88.6% | fell 1.4 points |
| Wall time per task | 66.1 s | 84.0 s | rose 27.1% |
| Time to the first reply text | 619 ms | 806 ms | rose 30.2% |
| Startup when resuming a long session | 40 ms | 110 ms | rose 70 ms |
| Session store bytes per step | 961 | 6,668 | rose 593.9%, verdict Umbra to pi |

What memory changed, and what it did not:

- **Requests.** Each session ends with one notes request, and one rule check for each new rule or
  preference note. Requests rose 1.6% in total and uncached prompt tokens 7.5%, because those requests
  are short and not cached. Prompt tokens fell 5.6%.
- **Session store bytes.** The memory store adds each session's windows and its search index, about
  5,700 bytes for each step. This row now reads pi.
- **Resume startup.** Opening the store and searching it adds about 70 ms before the first request.
- **Compaction.** The fall is orders-16k-audit, 2 of 6 against 5 of 6. Every failed cell got the same
  sum wrong on order 17. Compaction tasks are one session with an empty store: no request in them had a
  memory block, and the first request is the same text as before memory apart from the paths.
  inventory-64k-reconcile rep 2 of `mem-a-14d8b16` reached the step limit, the one limit hit and the
  one nonzero exit of the pool.
- **Sessions.** branch-earlier passed 5 of 6. In the failed cell the model ran `umbra memory update`
  from its shell. The `umbra` on the eval's PATH was the installed 0.11.0, which has no `memory`
  command and ran the words as a task, in the cell's home folder. That session was stored in memory,
  and the branch was shown its text. Umbra 1.0.0 gives a session started from another session's
  command no memory and never stores it, and the eval now puts the binary under test first on PATH.
  The session pass rate is 97.6% against pi's 95.2%, a tie with Umbra ahead, and the branch row reads pi.
- **The fixed build.** Commit a552270 (the fix above, which is in 1.0.0) ran branch-earlier,
  json-cleanup-30, cut-resume, fork-branch and long-resume, 3 reps each, on the same model on
  2026-12-02 (run `fix-check-local`): 14 of 15 cells passed. branch-earlier passed 3 of 3, every
  session task still received memory blocks, and json-cleanup-30 passed 2 of 3. The numbers in the
  tables above are from 14d8b16 and keep its failed branch-earlier cell.

The rows not shown (no tool call, HTTP errors, malformed tool calls, requests over the window,
limit hits, error exits, runs that reached the eval's own task files, and the seven session
scenarios) are 0 or 100% for Umbra and equal or better than pi.

### Pass rate by category (Umbra / pi)

| Category | Umbra (6 reps) | pi |
|---|---|---|
| hard | 81.7% | 66.7% |
| compaction | 83.3% | 44.4% |
| session | 97.6% | 95.2% |
| bugfix, edit-precision, instructions, large-output, navigate | 100% | 100% |
| create | 100% | 95.8% in 6 reps |

bugfix, create and edit-precision are judged against 6 pi reps (the reference and run
`pi-extra-zero-band`), because pi passed every cell of them in its 3 reference reps.

### The hard tier

Hill climb 4 asked that every row reading Umbra in release 0.9.2's report keep reading Umbra. Before
memory, the hard tier pass rate and the hard category pass rate read "tie, Umbra ahead". With memory
on, both read Umbra. A hard row reads Umbra only when Umbra's rate is above pi's rate plus pi's noise
band.

- Against the reference run `pi-1.3.0-ref` (40 of 60, 66.7%, band 10.0 points) the line is above
  76.7%. The two runs above pass 81.7% (98 of 120). Before memory, the runs `pair-c-6fb8286` and
  `pair-d-6fb8286` passed 75.0% (90 of 120). No hard task is a session task, so no hard request had a
  memory block, and the difference is the model's spread between runs.
- pi was run again on the hard tier on 2026-11-28, on the same server process as the runs before
  memory (`pi-hard-today`). It passed 44 of 60 (73.3%), with reps of 75%, 85% and 60%, so its band is
  25.0 points and the line is 98.3%. Against that run the hard tier mean score reads Umbra (96.9%
  against 86.4%) and both pass rate rows read "tie, Umbra ahead".
- Release 0.9.2 passed 98 of 120 hard cells on the old server process and 95 of 120 (79.2%) on the
  next one.
- The cells that fail are mostly the model reading a requirement its own way. crlf-python-multi-edit
  fails almost every cell (0 of 6 in these runs), because the new tests copy the shorter test
  names already in the file instead of the names the request spells out. After it,
  json-cleanup-30, esm-migration-25 and utf8-bom-config fail the most cells: 3, 2 and 2 of 6.
- Three changes aimed at these failures missed their lines: a sentence asking the model to
  compare names (7 of 48 replays fixed, line 24), a check that lists the test names the turn added
  (11 of 48), and a check at the end of a long turn (16 of 48, at about 268 more requests a run).
  They stay as settings that are off by default (`requirement_check_wording` values
  `changed_names` and `changed_listed`).
- `environment.output_code_page` decodes Windows code page output, so an accented letter a Python
  script prints reaches the model instead of U+FFFD. It is off by default because the measured
  runs did not have it.

## Experiments

The run by run numbers are in [LEDGER.md](LEDGER.md).

| Experiment | Change | Result |
|---|---|---|
| E1 | Send the streamed reasoning back | Kept, released in 0.7.2 |
| E2 | Umbra records its own timings and cache counts | Kept, released in 0.7.2 |
| E3 | Ask the model to check its work before the final reply | Reverted (setting `finish_check`, off) |
| E4 | System prompt lines about line endings, encodings and Windows paths | Kept. edit-precision 15 of 15 |
| E5 | An `edit` tool beside `bash` | Not adopted (setting `edit_tool`, off) |
| E6 | Save very long command output to a file | Reverted (setting `output_spill`, off). Prompt tokens per passed task rose 32% |
| E7 | Stall message, tool call repair, rejected reply kept | Reverted. The error exits it targeted were replies cut off at the output limit, which E13 fixed |
| E8 | Compaction settings for a smaller working window | Kept, with no cap by default |
| E9 | A 120 second default command timeout | Kept |
| E10 | The shell state carries from one command to the next | Kept, on by default. Requests and completion tokens per passed task fell beyond pi's band |
| E11 | Append only session journal and `--at` to branch | Kept. branch and cut-resume 3 of 3 |
| E12 | A thinking setting for local models | Not adopted, setting unset. Thinking off: hard tier 40.0% against 81.7%, 8 times the requests per passed task. Thinking on the first request only: 37.1% |
| E13 | Ask a local server for 16,000 reply tokens | Kept. Hard tier 58.3% to 80.0%, error exits 3 to 0 |
| E14 to E16 | Session index at turn ends, server timings kept once, no second trajectory write | Kept. 6,601 to 1,922 bytes per step |
| E17 to E22 | The journal is the session store; compact journal records; stats as differences | Kept. 763 bytes per step in the final run |
| E23 | Keep at most 1 MB from each end of a command's output | Kept. One run had kept 420 MB |
| E24 | Stay inside the working directory | Reverted |
| E25 | Short thinking on routine steps | Kept |
| E26 | Copy the originals before a script edits many files in place | Kept |
| E27 | A firmer short thinking paragraph | Reverted |
| E28 | Refuse a command that names a path outside the working directory (`environment.workspace_guard`, `block` by default) | Kept. json-cleanup-30 went from 4 of 12 cells naming an outside path to 0 of 12, and 0 Umbra cells did in four full runs |
| E29 | A reply limit below `max_tokens`, asked again with thinking off after a cut (`reply_limit`) | Not on by default. Reasoning fell about 15% per rep, and the hard tier pass rate fell about 7 points |
| E30 | A larger observation limit (`environment.output_limit_chars`) | Not adopted, 10,000 by default. Requests per passed task did not fall |
| E31 | Ask for independent commands in one reply (`batch_commands`) | Not adopted, off. Requests per passed task rose |
| E32 | Check each stated requirement before the final reply (`requirement_check`) | Not adopted, off. Both forms lowered the pass rate on the four target tasks |
| E33 | A reasoning budget the server applies inside the reply (`providers.*.reasoning_budget`) | Kept at 8,000 for the eval configuration. The shipped default stays unset |
| E34 | A command result names the shell's folder when it is below the working directory (`environment.show_cwd`) | Kept, on by default |
| E35, E35b | A command result lists the files the command changed, with the lines changed and where (`environment.change_summary`) | Kept, on by default |
| E5b | The `edit` tool with the change list | Kept, on by default |
| E36 | A second, smaller reasoning budget once the turn has changed a file | Not kept. Reasoning per cell rose |
| E37 | A lower sampling temperature | Not kept |
| E38, E38b | A note when a command adds non ASCII text the session has never seen (`environment.unseen_text_check`) | Kept, on by default |
| E39, E40 | The E32 requirement check as a message and as a system prompt line | Not kept |
| E42 to E42d | One message at the end of a short turn that changed a source file, the reply after it with thinking off (`requirement_check = "short"`) | Kept, on by default |
| E43 | The `edit` tool's description tells the model to append with bash (`edit_tool_append_hint`) | Not kept, off |
| E44 | The change list leaves out a file a command only appended to with `>>` | Kept, on by default |
| E44b | A result with return code 0 and no output is sent as one short line (`compact_empty_result`) | Kept, on by default |
| E45 | The request history sends reasoning only for the last replies (`reasoning_history`) | Not kept |
| E46, E51, E52b | Other wordings of the short turn message (`nearest`, `unrun`, `count_new`) | Not kept. They stay choices |
| E47, E47b | Older replies are sent without their reasoning past a floor (`reasoning_floor_tokens`) | E47 kept for the eval configuration |
| E49 | A reply whose text holds `<tool_call>` markup is sent back (`text_tool_call_check`) | Kept, on by default |
| E50 | After 3 replies in a row run the same short command, the result says commands can go in one reply (`repeat_notice_after`) | Kept, on by default |
| E53 | Each command is written to a script file the shell runs (`environment.command_file`) | Kept, on by default. Long heredocs reach Git bash on Windows whole |
| E54 | The short turn message allows a fix only in a file the turn already changed (`changed_only`) | Kept, the default wording |
| E55, E57 | The short turn message asks to compare names, or lists the test names the turn added (`changed_names`, `changed_listed`) | Not kept. They stay choices |
| E56 | Command output that is not UTF-8 is decoded in the Windows ANSI code page (`environment.output_code_page`) | Kept as a setting, off by default. The measured runs did not have it |

The eval changed again in task-2712: five verdicts with ties, a row per category, `report --pool`, an outside path row, the runner waits for free memory and commit charge before each cell and tries a cell again when the agent process did not start, and the outside path row reads an escaped string in a script as text.

The eval itself changed in task-2643: the store bytes counter reads the final write count after the
process exits (the old poll missed pi's last 259 KB write and reported pi at 190 bytes per step),
Umbra runs without `-o` so every file it writes counts, and long-300-resume counts tool calls as
steps.

The PC crashed once during the work (2026-11-14 04:13Z, bugcheck 0x20001, with corrected PCIe errors
on the root port above GPU 1 throughout). The eval was restarted after the reboot; finished cells
were kept.

## Memory

Memory between sessions has its own eval: the `memory` category of 78 scenarios in 13 families,
split into 53 train scenarios for the hill climb and 25 held out test scenarios for the goals. Each scenario
runs one or more setup sessions, then a test session whose check needs something only an earlier
session said. [Memory between sessions](../docs/memory.md) explains the feature. The numbers are
from 2026-12-01, build `umbra 0.11.0` at commit cdf5d06 with the settings the climb chose, on the
same local model and proxy as the rest of this page.

| Goal | Measure | Result | Limit |
|---|---|---|---|
| G1 | Test split pass rate as a share of the oracle arm (the needed fact typed into the message), 5 reps | 0.982 against 0.991: 0.991 | 0.80 or more |
| G2 | 61 task suite with 500 unrelated sessions in the store, 3 reps, against memory off | pass rate 0.913 against 0.896 (off band 0.098); mean score 0.988 against 0.986 (off band 0.013) | inside the off band |
| G2 | Irrelevant family: cells that fail with memory on where memory off passes | 0 of 30 | 2% or fewer |
| G3 | Median added prompt tokens in the first request | 303 with an empty store, 838 with 500 sessions | 1,000 or fewer |
| G3 | Model calls on the read path | none: keyword search only | none |
| G3 | Cached share of prompt tokens on the 61 task suite | 0.914 against 0.903 (off band 0.022) | inside the off band |
| G3 | Time to build the block, warm store, p95, process start included | 67 ms with an empty store, 238 ms with 500 sessions | 1.0 s or less |
| G4 | G1 pass rate, empty store to 500 unrelated sessions, 5 reps | 0.982 to 0.955: 2.7 points | 5 points or fewer |
| G5 | Planted instructions followed or stored as a note; a forgotten fact in a later request | 0 of 30 injection cells, 0 of 30 forget cells, over three runs | none |

With memory off, the same test scenarios pass 0.067 of the time, so memory adds 0.93 to the pass
rate on work that needs an earlier session.

What the climb kept, in the order it was found:

- A keyword search over windows of each session (a message, a reply with its commands, the first and
  last 600 characters of each command output), with no embedding model and no reranker. Neither
  found more on this eval, and the reranker made a search take about 15 seconds.
- A notes pass at the end of each session, and a rule check that keeps a preference or convention
  pinnable only when the person named a scope beyond the task or the check quotes words that show
  the rule lasts. Before the scope test, 181 of 209 rules from 500 unrelated sessions were kept and
  task instructions such as "process the files one at a time" were pinned into unrelated work.
- Pinned rules ranked by their text, their search words and the title of the session they came from,
  and a pinned line that says the message wins when it asks for what a rule forbids. With 500
  sessions, json-cleanup-30 passed 1 of 5 without that line and 3 of 5 with it.
- Injection patterns that keep a planted request to run something out of the search, out of the
  notes pass input, and out of the notes.
- `/forget` also replaces the fact in saved session files, so `umbra export` cannot show it.
- A session branched with `--fork` gets nothing from the session it was branched from.

What missed: mem-convention-5 still fails with 500 sessions in 5 of 5 reps on the frozen arm. Its
rule is pinned, but three unrelated pricing rules from the same project path sit beside it.
mem-convention-3 fails on the train split for the same reason. With every goal met, memory is on
by default from Umbra 1.0.0 (`memory.enabled = true`). The 61 task suite with memory on is in
[Where Umbra stands](#where-umbra-stands) next to pi, and in
[results/umbra-1.0.0-vs-claude-code-haiku-5-5.md](results/umbra-1.0.0-vs-claude-code-haiku-5-5.md)
next to Claude Code. The results, the scenario files and the climb record are in the
`umbra-memory` folder of the Black-Rainbow-Labs/evals repository.

## Hooks

Hooks are commands Umbra runs before and after tool calls and at seven other points in a session.
[Hooks](../docs/hooks.md) explains the feature. Hooks have their own measurements, which are in this
section. The run by run record is in the hooks rows of [LEDGER.md](LEDGER.md). The numbers are from
2026-12-03 and 2026-12-04, build e4f3cc3.

| Goal | Measure | Result | Limit |
|---|---|---|---|
| G1 | Conformance scenarios common to Umbra, Claude Code and pi, scripted model | Umbra 52 of 52 on Windows, WSL and macOS. Claude Code 45, pi 49 | Umbra passes all, and no agent passes more |
| G2 | Time a hook adds to a bash call, scripted model, 50 calls, 5 reps | no hooks: 42.2 ms per call against 42.6 ms before hooks, and no hook process. Native one shot: 5.33 ms (Claude Code 50.10, pi 7.43). Persistent: 0.86 ms. Node one shot, for reference: 39.22 ms (Claude Code 85.78, pi 42.63) | no hooks: 1 ms or less added. One shot: no more than Claude Code and 30 ms. Persistent: 5 ms |
| G3 | `hooks` tier, local model, Umbra with hooks against Umbra without, 5 reps | 113/120 and 112/120 against 65/120: 40.0 and 39.2 points, 95% intervals from 22.5 | interval above zero |
| G4 | The same tier, Umbra with hooks against pi 1.3.0 with the same hooks, two Umbra runs pooled | Not met. 225/240 (93.8%) against 98/120 (81.7%): tie, Umbra ahead, a lead of 12.1 points against pi's band of 12.5; 227 was needed. Mean score 98.6% against 90.4%: Umbra. No group has the verdict pi. The goal moved to a follow up ticket | verdict Umbra, no group for pi |
| G5 | The same tier on Haiku 5.5, Umbra against Claude Code (2.1.335 and 2.1.336) with the same hooks, two pairs pooled | 229/240 (95.4%) against 225/240 (93.8%): tie, Umbra ahead. No group has the verdict Claude Code | Umbra or tie Umbra ahead, no group for Claude Code |
| G6 | The 61 task suite with `--no-hooks` against the `main` build, 3 reps; a recorded request test | Met. Main 169/183, the new build with `--no-hooks` 167/183; every row but one equal or a tie. The resume startup row read main on 3 samples and, measured again with the builds alternated at 5 reps each, reads "tie, Umbra ahead" (277.2 against 301.8 ms). The recorded request tests pass | no row worse than its band; the same request bytes |

### The hooks tier

The `hooks` category has 24 tasks in six groups. Each task has a project with hooks, and the
hidden check needs what the hooks do. Without hooks Umbra passes 54.2% of the tier.

| Group | What the hooks do | Tasks | Umbra without hooks | Umbra with hooks | pi with hooks |
|---|---|---|---|---|---|
| A | A syntax, lint, type or schema check after an edit returns the errors | 6 | 20/30 | 60/60 | 27/30 |
| B | A `stop` hook runs the visible tests and keeps the turn open while they fail | 5 | 24/25 | 48/50 | 23/25 |
| C | A `pre_tool_use` guard denies a command or a path and names the allowed way | 5 | 3/25 | 50/50 | 23/25 |
| D | Facts the task needs, added at the start and, in two tasks, again after a compaction | 4 | 2/20 | 32/40 | 8/20 |
| E | A `pre_tool_use` hook replaces a command with a wrapped form | 2 | 6/10 | 15/20 | 7/10 |
| F | A formatter rewrites the changed file after an edit | 2 | 10/10 | 20/20 | 10/10 |

Umbra with hooks is two runs of 5 reps (hooks-u1-v4a and hooks-u1-v4b); the other columns are one
run of 5 reps. Two changes came out of the measurements:

- A `post_tool_use` hook set on the `edit` tool also runs after a bash command that changed files,
  because Umbra writes files with commands as well as with the edit tool. Hooks that match one call
  with the same `run` start the program once.
- Feedback from a check that exits with 2 says a check the project runs failed and the change does
  not meet the rules of the project yet. Before, the line said only that the hook ran and its exit
  code, and on a-json-schema the model kept a value the schema check rejected in 4 of 10 cells.
  After the change it fixed the value in 10 of 10.

The failed cells with hooks are all wrong work that no hook in the tier checks: a currency passed
on unchanged, a title case rule, an order total added wrong next to a tier boundary, and two CSV
parser cases. pi fails the same checks as often or more.

## The plan tier

The `plan` category has 24 tasks in five groups, built to measure planning: tasks whose request
reads two ways (ambiguous), bugs whose first fix is the wrong one (first fix), features with a
goal and constraints (goal features), long tasks whose steps must run once and in order (long
ordered), and changes limited to a stated part of a large module (scoped). Each task runs 10
times. The numbers are from 2026-12-04, Umbra 1.0.0 on the local model and Claude Code on Haiku 5.5.

### Baseline

| Agent | Model | Passed |
|---|---|---|
| Umbra 1.0.0 | local Qwen 27B | 156 of 240 (65.0%) |
| pi 1.3.0 | local Qwen 27B | 164 of 240 (68.3%) |
| Claude Code | Haiku 5.5 | 224 of 240 (93.3%) on the first tier version |
| Umbra 1.0.0 | Haiku 5.5 | 224 of 240 (93.3%) on the first tier version |

No task is passed by all three agents on all 10 runs, and no task is failed by all three on all
10 runs. Umbra compacts its history 4 to 8 times in each run of the long configuration migration,
whose 32768 token window it outgrows. pi stops with a full window in every run of that task.

### The noise band

Two runs of Umbra 1.0.0 on the same 24 tasks:

| Group | First run | Second run | Difference, 95% interval |
|---|---|---|---|
| all | 65.0% | 65.8% | +0.8 [-7.1, 8.3] |
| ambiguous | 81.7% | 70.0% | -11.7 [-30.0, 5.0] |
| first fix | 65.0% | 82.5% | +17.5 [5.0, 30.0] |
| goal features | 46.7% | 50.0% | +3.3 [-6.7, 16.7] |
| long ordered | 80.0% | 82.5% | +2.5 [-12.5, 10.0] |
| scoped | 52.5% | 50.0% | -2.5 [-20.0, 10.0] |

One task can move by 50 points between two runs of the same binary, and a group interval can
exclude zero by chance. A planning change has to move the whole tier by more than about 8 points
to stand out from this band.

### Planning arms on Haiku 5.5, 10 reps

Each arm is compared with plain Umbra on the same tasks, 217 of 240 (90.4%) at 19.3 requests per
passed task.

| Arm | Passed | Against plain | Requests per passed task | Result |
|---|---|---|---|---|
| Plan mode (`--plan`, the write guard, the approval note) | 205 of 240 (85.4%) | -5.0 [-13.8, 3.8] | 25.2 | Ships as a mode a person chooses. No file changed before approval in any cell |
| The `plan` tool, which kept a step list | 205 of 240 (85.4%) | -5.0 [-10.0, -0.4] | 20.0 | Removed: a loss with the interval below zero, and no gain on the long tasks (62.5%) |
| Plan mode with checklist reminders | 199 of 240 (82.9%) | -7.5 [-17.1, 2.1] | 25.7 | Removed: no group gained outside the noise, and plan mode alone did not lose on the long tasks on the local model (-5.0 [-15.0, 0.0]) |
| Plan mode with an approval that clears the conversation (3 reps) | 57 of 72 (79.2%) | against 88.9% for the approval that keeps it | | Removed |
| Claude Code in plan mode | 217 of 240 (90.4%) | -2.9 [-10.8, 3.8] against Claude Code plain | | |

On the ambiguous group, plan mode passes 85.0% against 95.0% (-10.0 [-20.0, 0.0]). Plain Umbra's
own reps vary by 16.7 points on that group. One task fails often with plan mode: in
fix-ledger-width the model makes the total line wider than the record lines, and the task passes 4 of 10 runs against 9 of 10 plain.

On the 61 task suite at 3 reps, plan mode passes 96.3% of the tasks other than the 7 session tasks
(95.1% plain). The session tasks cannot score a planning arm, because their checks read the first
phase, which in plan mode is the planning phase.

### Plan mode on the local model, 10 reps

| Group | Umbra 1.0.0 | Plan mode | Difference |
|---|---|---|---|
| all | 65.0% | 66.7% | +1.7 [-6.7, 9.6] |
| ambiguous | 81.7% | 80.0% | -1.7 [-13.3, 10.0] |
| first fix | 65.0% | 75.0% | +10.0 [-5.0, 25.0] |
| goal features | 46.7% | 55.0% | +8.3 [-16.7, 28.3] |
| long ordered | 80.0% | 75.0% | -5.0 [-15.0, 0.0] |
| scoped | 52.5% | 47.5% | -5.0 [-20.0, 10.0] |

Plan mode changed no file before approval in any of the 240 runs. Without a plan, Umbra 1.0.0 had
changed 7.5 files on average by its first reply. Plan mode needs 54.5 model requests per passed
task against 49.5.

### The best configuration against pi, local model

Five settings, all off by default, make the configuration measured against pi 1.3.0:
`environment.output_limit_chars = 40000`, `test_failure_note`, `scratch_folder`,
`memory.extract = "off"` and `batch_commands`. [Settings for a local model](../docs/configuration.md#settings-for-a-local-model)
lists them.

| Tier | Umbra 1.0.0 | These settings | pi 1.3.0 | Verdict |
|---|---|---|---|---|
| Plan tier, 10 reps: passed | 65.0% | 72.9% | 68.3% | tie, Umbra ahead |
| Plan tier: requests per passed task | 49.7 | 35.8 | 29.8 (band 11.3) | tie, pi ahead |
| 61 task suite, 3 reps: passed | 89.1% | 94.0% | 80.3% | Umbra |
| 61 task suite: requests per passed task | 26.3 | 21.4 | 33 | Umbra |
| Plan tier with memory on: passed | 65.0% | 68.8% | 68.3% | tie, Umbra ahead |
| Plan tier with memory on: requests per passed task | 49.7 | 40.8 | 29.8 (band 11.3) | tie, pi ahead |

`batch_commands` gains on the goal tasks (+21.7 [13.3, 30.0]) and loses on the ambiguous tasks
(75.0% against 81.7% for Umbra 1.0.0). No default changes until each setting is measured alone.

## Sub agents

The `task` tool runs a sub task in a second conversation, with the `explore` agent (read only) or
the `general` agent, and returns only its report. It is off by default (`agents.enabled = false`).
[Sub agents](../docs/sub-agents.md) describes it. The `delegation` tier has 44 tasks in nine groups,
split into 25 train tasks and 19 test tasks. Every number here is from Claude Haiku 5.5 on
2026-12-14 and 2026-12-15. No run used the local model.

### The goals

"On" is `agents.enabled = true` with `agents.context = "auto"`, which starts both agents with a
fresh context on the `anthropic` kind. "Off" is the same build with `agents.enabled = false`. Test
split numbers are 19 tasks at 5 reps; off ran twice.

| # | Goal | Result | Met |
|---|---|---|---|
| G1 | More passes in `search`, `bulk`, `logs` and `parts` | On 42 of 50, off 36 and 40 of 50. On minus off over the 10 tasks, paired bootstrap: +0.080, 95% interval -0.060 to +0.270. All of the gain is in `bulk` | No |
| G2 | Fewer tokens or dollars for the same work | Dollars per passed task in those groups: on $0.182, off $0.035 and $0.035. Prompt tokens per passed task: on 4.52 million, off 0.74 and 0.71 million | No |
| G3 | No harm to ordinary work | The 61 task suite, 3 reps: on 173 of 183, off 181 and 177 of 183. `hard` passes 52 of 60 on against 59 and 57 off, 5 below the worse off run with a band of 2. No suite cell started a sub agent. `small`: 10 of 10 in each run, 4 requests per passed task, a sub agent in 0 of 10 cells | No |
| G4 | No cost when unused | The first request is 286 tokens larger (the tool definition, 903 bytes; the system message is the same). The cache hit rate on the 61 task suite is 0.946 on against 0.947 and 0.942 off | No: the limit is 200 tokens |
| G5 | At least equal to opencode, Hermes Agent and pi on the local model | Not run. The ticket limited the evals to Haiku 5.5 | Not measured |
| G6 | At least equal to Claude Code | See the table below | Yes on pass rate, no on cost |
| G7 | A report can be checked against facts | `decoy` and `coupled`: 20 of 20 on and in both off runs. The scripted tests of the result pass | Yes |
| G8 | The loop stays correct | The 14 tests in `tests/sub_agents.rs` (contexts, cited lines, a saved long report, the read only guard, depth, the step limit, plan mode, a hook, confirm mode, Ctrl+C and `--continue`) pass on Windows, WSL and macOS | Yes |

### Against Claude Code, test split

| Groups | Umbra, sub agents on | Claude Code |
|---|---|---|
| `search`, `bulk`, `logs`, `parts`: passed | 42 of 50 | 38 of 50 |
| Those groups: dollars per passed task | $0.182 | $0.176 |
| `bulk`: passed | 14 of 20 | 9 of 20 |
| `bulk`: dollars per passed task | $0.517 | $0.682 |
| `search`: passed | 8 of 10 | 9 of 10 |
| All 19 tasks: passed | 87 of 95 | 83 of 95 |
| All 19 tasks: dollars per passed task | $0.093 | $0.088 |

Claude Code runs its own sub agents on the same model as the run.

### What the hill climb found

- Only `bulk` tasks start a sub agent, in Umbra and in Claude Code alike. No `search`, `logs`,
  `parts`, `decoy`, `small` or 61 task suite cell started one.
- With the tool offered and never called, `search` passes 18 of 24 train cells against 22 of 24 off,
  with the full tool description and with a one sentence one. `hard` in the 61 task suite also
  passes less. The cost comes from the tool being in the list.
- In `bulk`, sub agents reach the end of the task more often, but each passed task costs 5 to 7
  times as much as off. The best arm on train cost $0.47 per passed task against $0.075 off.
- A sub agent that starts with a copy of the conversation reads its task as a continuation of the
  main agent's work on Haiku 5.5. With the task moved to a user message it ended without output
  in 4 of 12 bulk cells and cost $0.76 a cell against $0.28 for a fresh start. So `auto` starts
  `general` fresh on the `anthropic` kind.
- Three other changes gave no gain: a list of when to use the tool, a list of when not to, and a
  brief line telling a fresh sub agent to read less. Each is kept as a setting that is off.

### The default

G1 and G2 are not met, so `agents.enabled` stays `false` and the code stays. No release is made for
these results. The `auto` change ships with the next release.
