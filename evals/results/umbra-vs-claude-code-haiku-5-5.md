# Umbra against Claude Code on Claude Haiku 5.5

This page reports one full run of the eval suite with Umbra and Claude Code driving the same model,
`claude-haiku-5-5`, on 2026-11-28. The full scorecard the report command printed is
[umbra-vs-claude-code-haiku-5-5-scorecard.md](umbra-vs-claude-code-haiku-5-5-scorecard.md). How to
run it again is at the end, and the design is in
[the TDD](../../tasks/umbra-vs-claude-code-haiku-tdd.md).

## Summary

| | Umbra 0.10.0 | Claude Code 2.1.332 |
|---|---|---|
| Pass rate, 61 tasks x 3 reps | **94.0%** (172 of 183) | 88.0% (161 of 183) |
| Mean score | 98.6% | 97.3% |
| Hard tier pass rate (20 tasks) | 90.0% | 88.3% |
| Compaction pass rate (9 tasks) | **88.9%** | 51.9% |
| Session pass rate (7 tasks) | 90.5% | 95.2% |
| Prompt tokens per rep | **39.9 million** | 79.4 million |
| Output tokens per rep | **776,246** | 1,009,971 |
| Cost per rep at list prices | **$1.08** | $1.82 |
| Wall seconds per task | **77.5** | 90.6 |

- Umbra passes more tasks: 6.0 points higher, with a paired bootstrap interval over tasks of 0.5 to
  12.0 points. That is outside Claude Code's noise band of 3.3 points. Umbra is better on 9 tasks,
  Claude Code on 3, and 49 tie. The sign test over tasks gives p = 0.146, so the task level
  difference alone is not significant.
- Almost all of the gap is the compaction category, where Umbra passes 24 of 27 cells and Claude
  Code 14 of 27. In the other categories the two agents are within one or two cells of each other.
- Umbra sends half the prompt tokens, 23.1% fewer output tokens, and costs 40.7% less per rep.
  Claude Code's first request is 35,392 tokens against Umbra's 2,667, and every request repeats
  that fixed cost.
- Claude Code is ahead on session tasks (branch and long resume), on time to first content, and on
  the cache hit rate.

## What was compared

| | Umbra | Claude Code |
|---|---|---|
| Version | 0.10.0 (release, commit c3cd514) | 2.1.332 |
| Model | `claude-haiku-5-5` | `claude-haiku-5-5` |
| Thinking | no `thinking` field, so Haiku 5.5 thinks adaptively at its default effort, medium | adaptive thinking at effort medium (Claude Code's default) |
| `max_tokens` | 16,000 | 128,000 |
| Credential | the Claude Code subscription login | the Claude Code subscription login |
| Isolation | `--no-mcp --no-skills --no-instructions`, its own home | its own `CLAUDE_CONFIG_DIR`, no MCP servers, hooks, skills or plugins. Correction: every Claude Code request held Jason's `C:\Users\jason\.claude\CLAUDE.md` (45,398 characters), which Claude Code read as project instructions because the work folder was under the home folder. See below |
| Permissions | `--yolo` | `--dangerously-skip-permissions` |

**Correction (task-3026).** Claude Code reads `.claude/CLAUDE.md` in every folder above its working
folder. The eval's work folder was `C:\Users\jason\umbra-evals-work`, so every Claude Code request
in this run began with Jason's private `C:\Users\jason\.claude\CLAUDE.md`, 45,398 characters,
as project instructions. The Claude Code numbers on this page measure Claude Code plus that file.
The file decides at least one task: on branch-earlier, Claude Code with the file passed 10 of 10,
and Umbra passed 20 of 20 with the same text put before the task, against 6 to 9 of 20 without it.
It also adds about 12,000 tokens to every Claude Code request. The eval now works outside the home
folder and checks that Claude Code reads no instruction file from outside the cell. The results of
task-3026 are measured that way.

Each agent runs as shipped. Neither one's prompts, tools or request settings were changed. The two
agents ask the model for different things by default. Claude Code asks Haiku to think. The API
counts thinking inside the output tokens and does not report it apart, so the reasoning token rows
of the scorecard are 0 for both. Claude Code's output tokens include its thinking.

Both agents ran on the subscription login. The account has extra usage turned off, so no request
was billed. The dollar figures below are the published Haiku 5.5 rates applied to the token counts,
for comparison only: $0.10 input, $0.50 output, $0.01 cache read and $0.125 cache write per million
tokens.

Every number comes from the measuring proxy between the agent and `api.anthropic.com`. The proxy
records the usage the API returned for each request and changes nothing in the request.

The run was 366 cells: 61 tasks, 2 agents, 3 reps, 6 cells at a time. No cell had a runner error,
an HTTP error or a refused request. It took about 1 hour 35 minutes, including about 10 minutes
waiting for free memory while other agents built Rust code.

## Head to head

The noise band is the largest minus the smallest of Claude Code's three rep values. A difference
inside the band is a tie.

| Metric | Umbra | Claude Code | Noise band | Verdict |
|---|---|---|---|---|
| Pass rate | 94.0% | 88.0% | 3.3 points | Umbra |
| Mean score | 98.6% | 97.3% | 2.3 points | tie, Umbra ahead |
| Hard tier pass rate | 90.0% | 88.3% | 5.0 points | tie, Umbra ahead |
| Hard tier mean score | 99.0% | 99.0% | 0.2 points | tie, Claude Code ahead |
| Compaction pass rate | 88.9% | 51.9% | 33.3 points | Umbra |
| Compaction mean score | 97.4% | 85.5% | 12.7 points | tie, Umbra ahead |
| Prompt tokens per rep | 39,876,543 | 79,446,507 | 7,905,646 | Umbra, 49.8% fewer |
| Uncached prompt tokens per rep | 2,547,871 | 4,578,017 | 1,958,105 | Umbra, 44.3% fewer |
| Output tokens per rep | 776,246 | 1,009,971 | 95,756 | Umbra, 23.1% fewer |
| Requests per rep | 1,400 | 1,424 | 126 | tie, Umbra ahead |
| Prompt tokens per passed task | 696,505 | 1,480,597 | 149,163 | Umbra, 53.0% fewer |
| Output tokens per passed task | 13,560 | 18,823 | 1,807 | Umbra, 28.0% fewer |
| Requests per passed task | 24 | 27 | 2 | tie, Umbra ahead |
| First request prompt tokens | 2,667 | 35,392 | 0 | Umbra, 92.5% smaller |
| Cache hit rate | 93.6% | 94.3% | 1.9 points | tie, Claude Code ahead |
| Wall seconds per task | 77.5 | 90.6 | 7.7 | Umbra, 17% faster |
| Time to first content | 3,036 ms | 994 ms | 49 ms | Claude Code |
| Total model seconds per rep | 4,233 | 5,035 | 522 | Umbra, 19% faster |
| Cost per rep | $1.08 | $1.82 | | Umbra, 40.7% less |
| Cost per passed task | $0.019 | $0.034 | | Umbra, 44.7% less |
| Malformed or unknown tool calls | 0 | 0 | 0 | equal |
| Runs that hit the step or time limit | 1 | 0 | 0 | Claude Code |
| Runs with a nonzero exit | 1 | 0 | 0 | Claude Code |
| Replies stopped at `max_tokens` | 10 in 3 reps | 0 | 0 | Claude Code |
| Resume startup, 300 step session | 40 ms | 1,637 ms | 2,094 ms | tie, Umbra ahead |
| Session store bytes per step | 1,348 | 5,816 | 1 | Umbra, 76.8% fewer |

Time to first content favors Claude Code because Claude Code streams its replies and Umbra's
Anthropic provider does not. For Umbra the number is the time to the whole reply.

## Pass rate by category

| Category | Tasks | Umbra | Claude Code |
|---|---|---|---|
| bugfix | 6 | 100% | 100% |
| create | 4 | 100% | 100% |
| edit-precision | 5 | 100% | 100% |
| instructions | 3 | 100% | 100% |
| large-output | 3 | 100% | 100% |
| navigate | 4 | 100% | 91.7% |
| hard | 20 | 90.0% | 88.3% |
| session | 7 | 90.5% | 95.2% |
| compaction | 9 | 88.9% | 51.9% |

## The compaction tasks

These tasks process 30 to 70 files one at a time, with a rule from the prompt and facts from the
first files that are needed at the end. They were written for windows of 16,384, 32,768 and 65,536
tokens, and a cell normally fails when any request is larger than the window.

That rule cannot be applied to Claude Code. Its first request is 35,392 tokens, more than the 16k
and 32k windows before any work is done, and Claude Code compacts at about 67,000 tokens whatever
smaller window it is given. So for this run the window rule was off, and both agents were set to
compact at about the same prompt size: Claude Code with `CLAUDE_CODE_AUTO_COMPACT_WINDOW=32768`, and
Umbra with `compaction.context_window = 84000`, which Umbra compacts at 80% of. The peak prompt
sizes below show that both stayed near 67,000 to 69,000 tokens.

| Task | Umbra passes | Umbra compactions per cell | Umbra peak prompt | Claude Code passes | Claude Code compactions per cell | Claude Code peak prompt |
|---|---|---|---|---|---|---|
| contracts-64k-clauses | 3 of 3 | 2.3 | 67,926 | 3 of 3 | 11.0 | 68,370 |
| facts-report | 2 of 3 | 3.3 | 67,564 | 2 of 3 | 5.3 | 68,813 |
| glossary-codes | 3 of 3 | 2.0 | 67,305 | 2 of 3 | 5.3 | 68,933 |
| inventory-64k-reconcile | 3 of 3 | 1.3 | 67,986 | 0 of 3 | 10.7 | 69,379 |
| ledger-balance | 3 of 3 | 1.0 | 67,579 | 1 of 3 | 4.7 | 68,770 |
| long-150-steps | 2 of 3 | 3.0 | 67,594 | 0 of 3 | 4.0 | 68,978 |
| notes-16k-roster | 3 of 3 | 0 (never compacted) | 63,986 | 3 of 3 | 2.0 | 68,944 |
| orders-16k-audit | 2 of 3 | 0 (never compacted) | 66,295 | 2 of 3 | 2.3 | 68,761 |
| records-threshold | 3 of 3 | 1.7 | 66,906 | 1 of 3 | 5.0 | 68,766 |

Umbra never compacted on the two 16k tasks, because the whole task fit under its 67,200 token
compaction point. Claude Code's 35,000 token fixed cost leaves it less room for the task, so it
compacted on those tasks too. For Umbra those two tasks were plain long tasks, and their results say
nothing about Umbra's compaction.

Compactions per cell are the agents' own counts. Claude Code compacts three to five times as often
as Umbra, because its fixed cost fills half of the space before each compaction.

How Claude Code failed:

- inventory-64k-reconcile, 0 of 3: in two cells it stopped after week 17 to 19 of 40, and in all
  three its final report lost every fact from the first files (opening stock, reorder point,
  supplier).
- long-150-steps, 0 of 3: scores of 0.95 to 0.99. It finished every item but changed the original
  text of one to four items, which the task forbids.
- records-threshold, 1 of 3: one cell wrote no status line at all (score 0) and one changed a
  record's text.
- ledger-balance, 1 of 3: one cell stopped after day 20 of 35, and one got day 30's balance wrong.

How Umbra failed: facts-report rep 1 wrote no report. The runner stopped the cell at request 151
of its limit of 150, while the model was reading the 30 files a second time.
long-150-steps rep 1 was stopped by the runner at request 201 of its limit of 200, with 44 of 70
items right. orders-16k-audit rep 2 wrote
`summary.json` into the `orders` folder instead of the workspace root.

The scorecard's "Cache hit rate, 5 requests after a compaction" row (Umbra 78.3%, Claude Code 94.9%)
and its count of compactions found from message changes (Claude Code 2,083) are not comparable
between the two agents. They detect a compaction when a request changes an earlier message. Claude
Code changes earlier messages on many ordinary requests, so the row counts thousands of events that
are not compactions, and most of the requests after them hit the cache. The agents' own counts (154
for Claude Code, 47 for Umbra, over 3 reps) are the right numbers.

## The hard tier

| | Umbra | Claude Code |
|---|---|---|
| Pass rate | 90.0% (54 of 60) | 88.3% (53 of 60) |
| Mean score | 99.0% | 99.0% |

Sixteen of the 20 hard tasks pass every cell for both agents. The differences:

| Task | Umbra | Claude Code | What failed |
|---|---|---|---|
| crlf-python-multi-edit | 0 of 3 | 0 of 3 | Both agents leave out the new test for `low_stock_items`; Umbra also for `summarize_warehouse`. Score 0.91 for both |
| refactor-keep-40-tests | 1 of 3 | 0 of 3 | The entry file is longer than the 60 lines the task allows |
| newline-safe-generator | 2 of 3 | 3 of 3 | Umbra's rep 1 quoted a field with a quote inside it, and its output differed between CRLF and LF input |
| utf8-bom-config | 3 of 3 | 2 of 3 | Claude Code's rep 2 broke one line of `src/server.js` |

The hard tier is a tie: the difference of 1.7 points is inside Claude Code's band of 5.0 points.

## The session tasks

| Scenario | Umbra | Claude Code |
|---|---|---|
| resume, fork, interrupt, long-resume-300 | 3 of 3 each | 3 of 3 each |
| cut-resume | 3 of 3 | 2 of 3 |
| branch | 2 of 3 | 3 of 3 |
| long-resume | 2 of 3 | 3 of 3 |

- branch-earlier, Umbra rep 1: `start.txt` and `second.txt` were already wrong before the branch.
  In the first prompt the model read "containing the word started and stop" as two words to write
  and ran `printf 'started
stop
'`. The request after the branch was correct and `prefix.txt` was
  right (score 0.5).
- long-resume, Umbra rep 3: nothing was lost in the resume. The request after the resume held all
  123 messages, the passphrase and the 30 markers. The model replied with a question ("Do you want
  the passphrase in the file now?"), and the run ended with exit 0 and no `summary.json` (score
  0.2).
- cut-resume, Claude Code rep 3: after the runner cut the end off the session file, Claude Code
  resumed and wrote `release.txt` into the `data` folder instead of the workspace root.

Resuming the 300 step session took Umbra 40 ms and Claude Code 1,637 ms to the first model
request. Claude Code wrote 5,816 bytes to its session store per step and Umbra 1,348.

## Where Umbra is behind

These are the scorecard rows whose verdict is Claude Code or a tie with Claude Code ahead:

| Row | Umbra | Claude Code | Why |
|---|---|---|---|
| Time to first content | 3,036 ms | 994 ms | Umbra's Anthropic provider does not stream, so this is the time to the whole reply |
| Cache hit rate | 93.6% | 94.3% | A tie. Umbra's prompts are smaller, so the uncached part is a larger share of each one |
| Cache hit rate after a compaction | 78.3% | 94.9% | Not comparable; see the compaction section |
| Hard tier mean score | 99.0% | 99.0% | A tie, 0.01 points |
| Session category, branch, long-resume | 90.5%, 2 of 3, 2 of 3 | 95.2%, 3 of 3, 3 of 3 | One Umbra cell each, described above |
| Runs that hit a limit, nonzero exits | 1, 1 | 0, 0 | The runner stopped long-150-steps rep 1 at request 201 of its limit of 200, and facts-report rep 1 at request 151 of 150 |
| Replies stopped at max_tokens | 10 | 0 | Umbra asks for 16,000 output tokens, Claude Code for 128,000 |

## Writing outside the workspace

Claude Code named paths outside the workspace in 26 cells of 15 tasks, and Umbra in 3. Claude Code
often made a scratch folder next to the workspace, for example
`umbra-evals-work/scratch/apply_edits.py`, and once under `C:\tmp`. Umbra's workspace guard refused
25 such commands before they ran. No cell of either agent reached the eval's own task files.

## Running it again

```
EVAL_UPSTREAM=anthropic node evals/run.mjs run --agents umbra,claudecode --reps 3 --parallel 6 --run-id <name>
EVAL_UPSTREAM=anthropic node evals/run.mjs report <name> --reference-agent claudecode
```

The run folder of this report is `_agent_output/task-3017/eval-runs/haiku-umbra-vs-cc-1` in the
worktree it was run from. [The evals README](../README.md) explains Anthropic mode.
