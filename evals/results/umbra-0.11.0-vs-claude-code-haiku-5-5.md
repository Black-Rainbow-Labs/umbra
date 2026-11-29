# Umbra 0.11.0 against Claude Code on Claude Haiku 5.5

This page reports the judging run of task-3026: one full run of the eval suite with Umbra 0.11.0
and Claude Code 2.1.332 driving `claude-haiku-5-5`, on 2026-11-29, in one run with the same work
folder. It gives the before and after of every goal row of
[the TDD](../../tasks/umbra-vs-claude-code-hillclimb-tdd.md), what changed in Umbra, and the rows
that are not met. The full scorecard the report command printed is
[umbra-0.11.0-vs-claude-code-haiku-5-5-scorecard.md](umbra-0.11.0-vs-claude-code-haiku-5-5-scorecard.md).
The run before this work is on [umbra-vs-claude-code-haiku-5-5.md](umbra-vs-claude-code-haiku-5-5.md).

## Claude Code's numbers before this run included a private file

Claude Code reads `CLAUDE.md`, `CLAUDE.local.md` and `.claude/CLAUDE.md` in every folder above
its working folder. The eval's work folder was `C:\Users\jason\umbra-evals-work`, so every Claude
Code request of task-3017 began with `C:\Users\jason\.claude\CLAUDE.md`, 45,398 characters of
Jason's private instructions, as project instructions. The work folder is now
`C:\umbra-evals-work`, and the runner refuses a Claude Code cell that has an instruction file
above its workspace. Claude Code's first request fell from about 35,000 to 19,362 tokens.

Without the file Claude Code is a stronger reference: in task-3017 it sent 1,009,971 output
tokens per rep, here 683,645. The "before" column of the goal table is task-3017, which measured
Claude Code with the file. The goals are judged on this run, where it has none.

## The goal rows

The goal is one full run of the released binary (61 tasks, both agents, 3 reps) in which every
row below holds. A row whose difference is smaller than Claude Code's noise band (the gap between
its best and worst rep) is a tie.

| Goal | Row | Before: Umbra 0.10.0 against Claude Code with the file (task-3017) | After: Umbra 0.11.0 against Claude Code (this run) | Claude Code band | Required | Result |
|---|---|---|---|---|---|---|
| G1 | Time to first content | 3,036 ms against 994 ms | 967.5 ms against 958.9 ms | 4.1 ms | at most 963.0 ms | **not met** by 4.5 ms |
| G2 | Replies stopped at `max_tokens` | 10 against 0 | 0 against 0 | | 0 | met |
| G3 | Runs that hit the step or time limit | 1 against 0 | 0 against 0 | | 0 | met (see the 10 rep runs) |
| G4 | Runs with a nonzero exit | 1 against 0 | 0 against 0 | | 0 | met (see the 10 rep runs) |
| G5 | Session pass rate | 90.5% against 95.2% | 100% against 95.2% | 14.3 | at or above Claude Code | met (see the 10 rep runs) |
| G6 | Cache hit rate | 93.6% against 94.3% | 94.6% against 95.7% | 0.3 | at least 95.4%, and above 93.6% | **not met**: above 93.6%, under 95.4% |
| G7 | Hard tier mean score | 99.0% against 99.0% | 98.8% against 97.9% | 4.5 | at least 93.4% | met |
| G8 | No row with the verdict "Claude Code" | seven rows | three rows: requests, time to first content, cache hit rate | | none | **not met** |
| G9 | Pass rate | 94.0% against 88.0% | 96.2% against 89.6% | 4.9 | Umbra | met |
| G9 | Compaction pass rate | 88.9% against 51.9% | 100% against 59.3% | 11.1 | Umbra | met |
| G9 | Prompt tokens per rep | 39.9M against 79.4M | 38.7M against 53.6M | 1.8M | Umbra | met |
| G9 | Output tokens per rep | 776,246 against 1,009,971 | 575,126 against 683,645 | 63,896 | Umbra | met |
| G9 | Cost per rep at list prices | $1.08 against $1.82 | $0.91 against $1.14 | | Umbra | met |
| G9 | Wall seconds per task | 77.5 against 90.6 | 60.3 against 64.5 | 5.5 | Umbra | **not met**: tie, Umbra ahead |

Other rows of the run:

| Row | Umbra | Claude Code | Verdict |
|---|---|---|---|
| Mean score | 99.6% | 96.4% | Umbra |
| Uncached prompt tokens per rep | 2,081,070 | 2,327,597 | Umbra |
| First request prompt tokens | 2,821 | 19,362 | Umbra |
| Requests, total | 1,403 | 1,299 | Claude Code (band 33) |
| Cache hit rate, 5 requests after a compaction | 90.2% | 92.2% | tie, Claude Code ahead |
| Hard tier pass rate | 88.3% | 88.3% | tie, Umbra ahead |
| Total model seconds | 3,384 | 3,665 | tie, Umbra ahead |
| Resume startup, long session | 38.7 ms | 368.3 ms | Umbra |
| Session store bytes written per step | 1,934 | 5,297 | Umbra |

The run was made on a quiet machine: 20 runs of `git status` took 1,131 to 1,196 ms before it and
1,136 to 1,467 ms during it, inside twice the quiet value.

### Why the requests row reads "Claude Code"

Seven Claude Code cells stopped early and failed:

| Cell | Requests | Requests in a Claude Code cell of the same task that did all the work | Wall seconds |
|---|---|---|---|
| records-threshold rep 2 | 2 | 86 (rep 1) | 8.2 against 201.5 |
| records-threshold rep 3 | 2 | 86 | 7.5 against 201.5 |
| inventory-64k-reconcile rep 1 | 23 | 90 (rep 3) | 67.3 against 233.6 |
| inventory-64k-reconcile rep 2 | 35 | 90 | 87.4 against 233.6 |
| long-150-steps rep 1 | 65 | 148 (reps 2 and 3) | 122.3 against 277 |
| ledger-balance rep 3 | 34 | 76 (reps 1 and 2) | 73.2 against 180 |
| glossary-codes rep 3 | 56 | 77 (reps 1 and 2) | 124.5 against 170 |

These cells are 436 requests short over 3 reps, 145 per rep, and the row differs by 104 per rep.
Counting Claude Code only on the cells it passed, and setting the tasks it never passed equal to
Umbra (inventory-64k-reconcile, ledger-balance, crlf-python-multi-edit), the row is 1,408.7 for
Claude Code against 1,402.7 for Umbra. Where Claude Code does all the work, Umbra sends the same
number of requests or fewer, except on facts-report (73 against 63). The row stays as the run
printed it.

### Why time to first content is 8.6 ms higher

| | Umbra | Claude Code |
|---|---|---|
| Requests | 4,205 | 3,894 |
| Mean | 967.6 ms | 958.9 ms |
| Standard error of the mean | 6.0 ms | 6.1 ms |
| Rep means | 953.5, 968.8, 980.3 ms | 956.7, 960.8, 959.1 ms |
| Mean time to the first byte | 902.2 ms | 891.3 ms |
| First byte to first content | 65.4 ms | 67.6 ms |

Compaction tasks have the slowest first content for both agents (Umbra 1,088 ms, Claude Code
1,102 ms), and Umbra sent 302 more requests on them because of the cells above. Weighted by the
same task mix the two agents differ by about 1 ms: Umbra's mean per task weighted by Claude Code's
request counts is 959.8 ms. All of the difference is before the first byte; after it Umbra is 2 ms
faster. Claude Code's band of 4.1 ms is smaller than the standard error of each rep mean. In
task-3017 the row was 3,036 ms against 994 ms; streaming and the thinking token count beta made
the change.

### Why wall seconds is a tie

| | Rep 1 | Rep 2 | Rep 3 | Mean |
|---|---|---|---|---|
| Umbra wall seconds per task | 59.5 | 60.9 | 60.4 | 60.3 |
| Claude Code wall seconds per task | 61.9 | 64.3 | 67.4 | 64.5 |

Every Umbra rep is under every Claude Code rep. Claude Code's reps spread by 5.5 seconds, in its
model time, and that spread is the band. With Claude Code's seven early stops counted at full
length its mean would be about 70 seconds against Umbra's 60.3.

### Why the cache hit rate is lower

| | Umbra | Claude Code |
|---|---|---|
| Uncached prompt tokens, 3 reps (r9) | 5,786,164 | 7,695,206 |
| Tokens read from the cache, 3 reps (r9) | 103,567,026 | 159,298,507 |
| Fixed prefix read on every request | 2,742 to 2,821 | 19,362 |

Umbra sends fewer uncached tokens than Claude Code in every category. The rate is lower because
Claude Code reads its 19,362 token fixed prompt from the cache on every request: about 66 million
of its cached reads. Without those reads its rate would be about 92.4%. The row was judged not
reachable without padding Umbra's prompt or sending requests only to read the cache, and it is
reported as not met.

## What changed in Umbra

Each change is a default of the shipped binary. The ones marked "Claude only" apply to the
Anthropic provider; the local model's requests are what release 0.10.0 sent, apart from the
workspace guard fix (checked with `umbra prompt`, which prints the same text apart from the
binary path).

| Change | Measured effect on Haiku 5.5 |
|---|---|
| The Anthropic provider streams, with `max_tokens` from the model's largest output (128,000) | Time to first content 3,036 to about 960 ms; 0 replies cut at `max_tokens` |
| The `thinking-token-count-2026-05-13` beta, with the estimate in the status bar | The first stream event arrives about 1 second after the request, as for Claude Code |
| Cache breakpoints on the fixed system text, the kept first part, the masked part and the newest message | A new session reads the tools and fixed instructions from the cache |
| No strict tool mode | Strict mode added about 400 ms before the first event of every request |
| `requirement_check = "auto"`, off for Claude only | Hard tier pass rate 90.0% against 85.8% with the check, output tokens 31% lower |
| `compaction.keep_first_ratio` 0.28 and `protect_recent_ratio` 0.1, Claude only, and a summary keeps the kept part | Cache hit rate of the 5 requests after a compaction 80.4% to 90.7%; compaction pass rate 94.4% to 98.1% (6 reps) |
| A `bash` description for Claude that says how a call relates to the turn, and that words such as "then stop" are instructions unless marked as content | branch-earlier 20 of 20 cells (6 to 9 of 20 before); eight probe prompts outside the eval kept every content word |
| Output limit 20,000 characters, Claude only | The 12,500 character files of inventory-64k-reconcile take one read; step limit hits 1 in 16 cells (about 1 in 3 at 10,000) |
| A run with no terminal tells a Claude model that nobody can answer a question | long-resume no longer ends with a question |
| A command that moves the shell to another folder says so, Claude only | Misplaced output files 4 of 20 to 2 of 20 cells |
| The summary runs before the mask pass when both are needed, Claude only | The summary request reads its whole prefix from the cache |
| The workspace guard no longer reads Perl's `=~` as the home folder | Two correct edits in unicode-locale-entry had been refused |
| A request that got no reply at all is sent again at once | Idle kept alive connections closed by the proxy cost 4 seconds each before |

Tried and not kept: placeholder and summary wording (no change in requests per cell), a finish
check that lists the requirements (more output tokens; not needed with the check off), effort low
(cache 94.9%, but hard tier mean score under Claude Code), `batch_commands` (the model does not
batch), `compaction.target_ratio` 0.4 (compaction pass rate 94.4% to 85.2%), and
`protect_recent_ratio` 0.1 alone (no change in the first request after a pass).

## The 10 rep runs

G3, G4 and G5 are decided by a few cells, so they also need 10 reps of the session category and of
long-150-steps and facts-report, both agents, and branch-earlier at 20 reps.

Both agents ran the released binaries in the same runs, on 2026-11-29.

| Run | Umbra passes | Claude Code passes | Limit hits, Umbra and Claude Code | Nonzero exits, Umbra and Claude Code |
|---|---|---|---|---|
| Session category, 7 tasks, 10 reps | 70 of 70 | 68 of 70 | 0 and 0 | 0 and 0 |
| long-150-steps, 10 reps | 9 of 10 | 6 of 10 | 0 and 0 | 0 and 0 |
| facts-report, 10 reps | 10 of 10 | 10 of 10 | 0 and 0 | 0 and 0 |
| branch-earlier, 20 reps | 20 of 20 | 15 of 20 | 0 and 0 | 0 and 0 |

G3, G4 and G5 hold in these runs: no Umbra cell reached a limit or exited with a nonzero code, and
Umbra passes at least as many session cells as Claude Code. Claude Code failed one cut-resume and
one long-resume cell. Umbra's one failure is a long-150-steps cell that changed the original text
of some items.

Time to first content in the 10 rep run, for information (it does not decide G1): Umbra a mean of
893 ms (median 874 ms) over 6,115 requests, Claude Code 887 ms (median 825 ms) over 6,076.

## The local model

Before the release the local suite ran for Umbra alone on `ninfer-qwen3.8-27b-coletti-v9`, on a
build that still sent the unattended wording, the note after `cd` and the summary first order to
every provider: 156 of 183 cells passed (85.2%), against 90.7% recorded for release 0.10.0 (hard
63.3% against 75.0%, compaction 85.2% against 92.6%). Those three changes were then limited to
the Anthropic provider, so the local model's requests are what release 0.10.0 sent apart from the
guard fix, and no second local run was made.

## How to run it again

```
EVAL_UPSTREAM=anthropic UMBRA_BIN=<umbra 0.11.0> node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>
EVAL_UPSTREAM=anthropic node evals/run.mjs report <name> --reference-agent claudecode
```

The analysis scripts behind the tables above (per cell requests, time to first content by task
mix, rep spreads, uncached tokens by cause) are in `_agent_output/task-3026/scripts` and
`_agent_output/task-3026/fable-scripts` of the task-3026 worktree.
