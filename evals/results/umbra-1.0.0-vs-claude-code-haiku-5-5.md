# Umbra 1.0.0 against Claude Code on Claude Haiku 5.5

This page reports one full run of the eval suite with Umbra 1.0.0 and Claude Code 2.1.333
driving `claude-haiku-5-5`, on 2026-12-01, 61 tasks, 3 reps of each agent. Umbra 1.0.0 is the
first release with memory between sessions on by default. The run used commit 14d8b16, which is
1.0.0 without the version number change, so `umbra --version` printed 0.11.0 and the scorecard
says 0.11.0. The full scorecard the report command printed is
[umbra-1.0.0-vs-claude-code-haiku-5-5-scorecard.md](umbra-1.0.0-vs-claude-code-haiku-5-5-scorecard.md).
The run before memory is on [umbra-0.11.0-vs-claude-code-haiku-5-5.md](umbra-0.11.0-vs-claude-code-haiku-5-5.md).

Each cell has its own home folder, so the memory store starts empty in every cell. A memory block
reaches the model only in the session tasks with more than one session: branch-earlier,
cut-resume, fork-branch, long-resume and long-300-resume. Every session ends with one notes request,
and with one rule check request for each new rule or preference note. Those are the 72.3
"requests without tools per rep" in the scorecard.

The pi eval of the pi agent and this run ran at the same time on the same machine, so the timing
rows are slower for both agents than in the 0.11.0 run, which ran on a quiet machine.

## Before and after memory

| Row | Umbra 0.11.0 | Umbra 1.0.0 | Claude Code 2.1.332 | Claude Code 2.1.333 |
|---|---|---|---|---|
| Pass rate | 96.2% | 95.6% | 89.6% | 90.2% |
| Mean score | 99.6% | 99.4% | 96.4% | 97.3% |
| Prompt tokens per rep | 38,700,398 | 38,574,967 | 53,618,225 | 53,702,463 |
| Uncached prompt tokens per rep | 2,081,070 | 2,137,218 | 2,327,597 | 2,397,681 |
| Completion tokens per rep | 575,126 | 575,877 | 683,645 | 728,010 |
| Requests per rep | 1,403 | 1,379 | 1,299 | 1,293 |
| First request prompt tokens | 2,821 | 2,838 | 19,362 | 19,362 |
| Cache hit rate | 94.6% | 94.4% | 95.7% | 95.5% |
| Cost per rep at list prices | $0.9138 | $0.9194 | $1.1445 | $1.1754 |
| Wall seconds per task | 60.3 | 89.7 | 64.5 | 99.4 |
| Compaction pass rate | 100.0% | 92.6% | 59.3% | 48.1% |
| Hard tier pass rate | 88.3% | 90.0% | 88.3% | 93.3% |
| Session pass rate | 100.0% | 100.0% | 95.2% | 100.0% |
| Resume startup, long session | 38.7 ms | 385.7 ms | 368.3 ms | 1,234 ms |
| Session store bytes written per step | 1,934 | 7,899 | 5,297 | 5,332 |
| Requests without tools per rep | 0 | 72.3 | 0 | 0 |

## The head to head rows

| Row | Umbra | Claude Code | Claude Code band | Verdict |
|---|---|---|---|---|
| Pass rate | 95.6% | 90.2% | 3.3% | Umbra |
| Mean score | 99.4% | 97.3% | 2.9% | tie, Umbra ahead |
| Prompt tokens per rep | 38,574,967 | 53,702,463 | 8,721,179 | Umbra |
| Completion tokens per passed task | 9,873 | 13,227 | 3,156 | Umbra |
| First request prompt tokens | 2,838 | 19,362 | 0.33 | Umbra |
| Compaction pass rate | 92.6% | 48.1% | 11.1% | Umbra |
| Requests, total | 1,379 | 1,293 | 182 | tie, Claude Code ahead |
| Cache hit rate | 94.4% | 95.5% | 0.2% | Claude Code |
| Mean time to first content | 1,169.7 ms | 1,078.8 ms | 69.4 ms | Claude Code |
| Wall seconds per task | 89.7 | 99.4 | 20.5 | tie, Umbra ahead |
| Hard tier pass rate | 90.0% | 93.3% | 5.0% | tie, Claude Code ahead |
| Hard tier mean score | 98.5% | 99.4% | 0.5% | Claude Code |
| Session store bytes written per step | 7,899 | 5,332 | 2.48 | Claude Code |

Paired over tasks, Umbra passes more reps of 6 tasks and Claude Code of 2; the other 53 tie.

### Why the requests row reads "tie, Claude Code ahead"

Seven Claude Code cells stopped early and failed:

| Cell | Requests | Requests in a Claude Code cell of the same task that did all the work | Wall seconds |
|---|---|---|---|
| records-threshold rep 3 | 2 | 86 (rep 1) | 8.9 against 210.6 |
| inventory-64k-reconcile rep 1 | 24 | 90 (rep 2, which failed on two lines) | 56.4 against 252.9 |
| inventory-64k-reconcile rep 3 | 25 | 90 | 67.7 against 252.9 |
| ledger-balance rep 2 | 34 | 79 (rep 1, which failed on one line) | 72.9 against 213.3 |
| long-150-steps rep 3 | 62 | 151 (rep 1, which failed on one line) | 136.5 against 298.1 |
| orders-16k-audit rep 3 | 40 | 52 (rep 2) | 85.3 against 112.7 |
| glossary-codes rep 2 | 56 | 77 (reps 1 and 3) | 131.7 against 182.5 |

Counting Claude Code only on the cells it passed, and setting the tasks it never passed equal to
Umbra (crlf-python-multi-edit, inventory-64k-reconcile, ledger-balance, long-150-steps), the row
is 1,400.5 for Claude Code against 1,379.0 for Umbra.

## What memory changed

- **Pass rate.** Umbra failed 8 cells, against 7 in 0.11.0. Five are tasks that failed in 0.11.0
  too: crlf-python-multi-edit in all 3 reps, newline-safe-generator rep 2 and
  refactor-keep-40-tests rep 3. The new failures are json-cleanup-30 rep 1, long-150-steps rep 1
  (item 61's original text changed) and orders-16k-audit rep 3 (the summary has no totals). Those
  three are single session tasks, so the store was empty and none of their requests had a memory
  block. symptom-elsewhere-dates and one newline-safe-generator cell failed in 0.11.0 and passed
  here. Claude Code's band on the pass rate is 3.3 points, and Umbra's pass rate moved 0.6 points.
- **Session tasks.** Every session task passed 3 of 3, as in 0.11.0.
- **Tokens and cost.** Prompt tokens per rep fell 0.3% and completion tokens rose 0.1%. The notes
  and rule check requests are short and are not cached, so uncached prompt tokens rose 2.7% and
  the cost of a rep rose 0.6%, from $0.9138 to $0.9194.
- **Disk writes.** The store adds about 6,000 bytes written per step, for the session's windows and
  the search index, so the row went from 1,934 to 7,899 bytes and now reads Claude Code.
- **Resume startup.** The row is the time from launch to the first request when long-300-resume
  continues a session of 300 steps, and this run has only 3 such cells (113 to 759 ms). The pi
  eval was running on the same machine, and with it `umbra --version` alone took about 180 ms.
  To measure memory alone, long-300-resume and long-resume then ran 5 reps with memory on and
  5 reps with `memory.enabled = false`, one after the other under the same load (runs
  `resume-mem-on` and `resume-mem-off`). With memory on the resume took 97 to 238 ms, median
  119 ms. With memory off it took 38 to 51 ms, median 48 ms. Memory adds about 70 ms at the
  median: it opens the store, checks that the session was indexed, and searches it before the
  first request. All 20 cells passed.

## A session started from another session's command

In the pi eval with memory on, one cell of branch-earlier failed because the local model ran
`umbra memory update ...` from its bash tool. The `umbra` on the eval's PATH was the installed
0.11.0, which took the words as a task and ran a whole session in the cell's home folder. The
next session indexed it, and a branch from before that point was shown its text. Umbra 1.0.0
fixes this: a session that another session's agent starts has memory off and is never stored, and
a note that an agent saves names that agent's session as its source. No cell of this run ran
`umbra` from a command, so the fix changes nothing measured here.

## How to run it again

```
EVAL_UPSTREAM=anthropic UMBRA_BIN=<umbra 1.0.0> node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>
EVAL_UPSTREAM=anthropic node evals/run.mjs report <name> --reference-agent claudecode
```
