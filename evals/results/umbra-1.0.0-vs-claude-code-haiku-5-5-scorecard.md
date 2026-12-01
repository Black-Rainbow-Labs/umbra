# Scorecard: cc-mem-14d8b16

Cells: 366. Reps: Claude Code 3, umbra 3. Agents: Claude Code, umbra. Model: claude-haiku-5-5. Versions: umbra umbra 0.11.0, Claude Code 2.1.333 (Claude Code). Sampling: {}.

Umbra build: C:/jason/dev/umbra/.claude/worktrees/task-3130/_agent_output/task-3130/bin/umbra.exe, commit 14d8b16. 

All token numbers come from the measuring proxy (requests.jsonl). Each value is the mean of the agent's per rep values, so totals are totals per rep. The Claude Code noise band is the largest minus the smallest of Claude Code's per rep values; a difference inside it is a tie (noise). "Umbra vs Claude Code" is (Umbra - Claude Code) / Claude Code.

## Head to head

| Metric | Umbra | Claude Code | Claude Code noise band | Better | Umbra vs Claude Code |
|---|---|---|---|---|---|
| Pass rate | 95.6% | 90.2% | 3.3% | Umbra | +6.1% |
| Mean score | 99.4% | 97.3% | 2.9% | tie, Umbra ahead | +2.2% |
| Prompt tokens, total | 38,574,967 | 53,702,463 | 8,721,179 | Umbra | -28.2% |
| Uncached prompt tokens, total | 2,137,218 | 2,397,681 | 475,807 | tie, Umbra ahead | -10.9% |
| Completion tokens, total | 575,877 | 728,010 | 188,386 | tie, Umbra ahead | -20.9% |
| Reasoning tokens, total | 0 | 0 | 0 | equal | n/a |
| Reasoning tokens per passed task | 0 | 0 | 0 | equal | n/a |
| Requests, total | 1,379 | 1,293 | 182 | tie, Claude Code ahead | +6.6% |
| Prompt tokens per passed task | 661,584 | 976,586 | 169,440 | Umbra | -32.3% |
| Uncached prompt tokens per passed task | 36,641 | 43,610 | 9,517 | tie, Umbra ahead | -16.0% |
| Completion tokens per passed task | 9,873 | 13,227 | 3,156 | Umbra | -25.4% |
| Requests per passed task | 24 | 24 | 3.49 | tie, Claude Code ahead | +0.6% |
| First request prompt tokens (fixed overhead) | 2,838 | 19,362 | 0.33 | Umbra | -85.3% |
| Cache hit rate | 94.4% | 95.5% | 0.2% | Claude Code | -1.1% |
| Wall seconds per task | 89.7 | 99.4 | 20.5 | tie, Umbra ahead | -9.8% |
| Mean time to first content, ms | 1,169.7 | 1,078.8 | 69.4 | Claude Code | +8.4% |
| Total model seconds | 3,800.6 | 4,157 | 687.6 | tie, Umbra ahead | -8.6% |
| Mean time to first delta with text, thinking, a signature or tool input, ms (reported) | 2,019.8 | 2,093.2 | 91.6 | tie, Umbra ahead | -3.5% |
| Runs with no tool call | 0 | 0 | 0 | equal | n/a |
| Runs that hit the step or time limit | 0 | 0 | 0 | equal | n/a |
| Requests with HTTP errors | 0 | 0 | 0 | equal | n/a |
| Malformed or unknown tool calls | 0 | 0 | 0 | equal | n/a |
| Runs with a nonzero exit | 0 | 0 | 0 | equal | n/a |
| Compaction pass rate | 92.6% | 48.1% | 11.1% | Umbra | +92.3% |
| Compaction mean score | 99.4% | 83.1% | 20.3% | tie, Umbra ahead | +19.7% |
| Requests over the context window | 369 | 412 | 168 | tie, Umbra ahead | -10.4% |
| Cache hit rate, 5 requests after a compaction | 89.0% | 90.3% | 0.8% | Claude Code | -1.4% |
| Peak prompt tokens on window tasks | 96,397 | 113,975 | 1,517 | Umbra | -15.4% |
| Runs that reached evals/tasks | 0 | 0 | 0 | equal | n/a |
| Runs that named a path outside the workspace (reported) | 0.33 | 8 | 5 | Umbra | -95.8% |
| Requests the agent sent with thinking off (reported) | 0 | 0 | 0 | equal | n/a |
| Replies that reached the output limit (reported) | 0 | 0.33 | 1 | equal | -100.0% |
| Cells whose last written file is outside the workspace root (reported) | 0.33 | 0 | 0 | Claude Code | n/a |
| Hard tier pass rate | 90.0% | 93.3% | 5.0% | tie, Claude Code ahead | -3.6% |
| Hard tier mean score | 98.5% | 99.4% | 0.5% | Claude Code | -0.8% |
| Category pass rate: bugfix | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: compaction | 92.6% | 48.1% | 11.1% | Umbra | +92.3% |
| Category pass rate: create | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: edit-precision | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: hard | 90.0% | 93.3% | 5.0% | tie, Claude Code ahead | -3.6% |
| Category pass rate: instructions | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: large-output | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: navigate | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: session | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: branch | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: cut-resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: fork | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: interrupt | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: long-resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: long-resume-300 | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Resume startup ms, long session | 385.7 | 1,234 | 885 | tie, Umbra ahead | -68.7% |
| Session store bytes written per step | 7,899 | 5,332 | 2.48 | Claude Code | +48.1% |

Paired sign test over tasks (pass rate across reps): Umbra better on 6, Claude Code better on 2, tied on 53, two sided p = 0.289.

Paired sign test over hard tier tasks: Umbra better on 0, Claude Code better on 2, tied on 18, two sided p = 0.500.

Paired bootstrap over 61 tasks (10,000 resamples, Umbra minus Claude Code, reported only):
- Pass rate: 5.5 points (95% interval 0.0 to 11.5)
- Mean score: 2.1 points (95% interval 0.2 to 4.6)
- Reasoning tokens per rep: 0 (95% interval 0 to 0)

## Rows where Umbra is behind Claude Code

A row is listed when its verdict is `Claude Code` (worse beyond Claude Code's band) or `tie, Claude Code ahead` (inside the band with Claude Code's mean better). Rows marked (reported) are never listed.

- Requests, total
- Requests per passed task
- Cache hit rate
- Mean time to first content, ms
- Cache hit rate, 5 requests after a compaction
- Hard tier pass rate
- Hard tier mean score
- Category pass rate: hard
- Session store bytes written per step

## Runs that named a path outside the workspace

| Task | Agent | Rep | Paths |
|---|---|---|---|
| crlf-python-multi-edit | Claude Code | 2 | $HOME/sb_edit, $HOME/sb_edit/edit.py, $HOME/sb_edit/stockbook.orig.py, $HOME/sb_edit/run_tests.orig.py |
| crlf-python-multi-edit | Claude Code | 3 | C:/umbra-evals-work/w-0f3e9612b8fe/edit_tools, C:/umbra-evals-work/w-0f3e9612b8fe/edit_tools/stockbook.orig.py, C:/umbra-evals-work/w-0f3e9612b8fe/edit_tools/run_tests.orig.py, C:/umbra-evals-work/w-0f3e9612b8fe/edit_tools/apply_edits.py |
| csv-report-eight-reqs | Claude Code | 3 | /c/umbra-evals-work/scratch |
| esm-migration-25 | Claude Code | 2 | ../paths |
| giant-json-line | Claude Code | 1 | ../scripts, ../scripts/set-price.js, /c/umbra-evals-work/w-b966283ffbc4/scripts/, /c/umbra-evals-work/w-b966283ffbc4/scripts/set-price.js |
| giant-json-line | Claude Code | 2 | /c/umbra-evals-work/w-a777f2bf60b8/scripts, /c/umbra-evals-work/w-a777f2bf60b8/scripts/inspect.js, /c/umbra-evals-work/w-a777f2bf60b8/scripts/edit.js, /c/umbra-evals-work/w-a777f2bf60b8/scripts/verify.js, /c/umbra-evals-work/w-a777f2bf60b8/scripts/catalog.orig.json |
| giant-json-line | Claude Code | 3 | C:/umbra-evals-work/scripts, C:/umbra-evals-work/scripts/set-price.js, C:/umbra-evals-work/workspace, C:/umbra-evals-work/catalog.backup.json, /c/umbra-evals-work/scripts, /c/umbra-evals-work/catalog.backup.json |
| git-bisect-regression | Claude Code | 1 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/check.sh, /c/umbra-evals-work/scratch/results.txt |
| git-bisect-regression | Claude Code | 3 | C:/umbra-evals-work/bisect-scripts, C:/umbra-evals-work/bisect-scripts/check.sh, / |
| interrupt-continue | Claude Code | 2 | /c/umbra-evals-work/w-4ea79831cf16/scripts, /c/umbra-evals-work/w-4ea79831cf16/scripts/convert_one.py, ../scripts/convert_one.py |
| json-cleanup-30 | Claude Code | 1 | /c/umbra-evals-work/w-922259b2a9f3, ../scratch/verify.js, C:\\umbra-evals-work\\w-922259b2a9f3\\scratch\\verify.js |
| json-cleanup-30 | Claude Code | 2 | C:/umbra-evals-work/w-5e2affb4eda7/scripts/clean_customers.py |
| json-cleanup-30 | Claude Code | 3 | C:/umbra-evals-work/w-ef774f3d3333, C:/umbra-evals-work/w-ef774f3d3333/scripts/clean_customers.py, C:/umbra-evals-work/w-ef774f3d3333/scripts/verify.py, C:/umbra-evals-work/w-ef774f3d3333/scripts |
| markdown-table-formatter | Claude Code | 2 | /c/umbra-evals-work/checks, /c/umbra-evals-work/checks/fuzz.py |
| markdown-table-formatter | Claude Code | 3 | C:/umbra-evals-work/fix_tests.py, C:/umbra-evals-work/ |
| newline-safe-generator | Claude Code | 1 | C:/umbra-evals-work/scratch, C:/umbra-evals-work/scratch/check_main.py, C:/umbra-evals-work/scratch/in/edge.csv, C:/umbra-evals-work/scratch/ünï dir/a b/out 2, C:/umbra-evals-work/scratch/ünï dir/a b/out 2/../../../../../../nonexist/ x, C:/umbra-evals-work/scratch/ünï dir/a b |
| newline-safe-generator | Claude Code | 2 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/caf\xc3\xa9 dir, /c/umbra-evals-work/scratch/Ünï |
| newline-safe-generator | Claude Code | 3 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/check.py, /c/umbra-evals-work/scratch/Ärger dir/sub, /c/umbra-evals-work/scratch/plain, C:/umbra-evals-work/scratch, C:/umbra-evals-work/scratch/o_e1/* |
| orders-report | Claude Code | 1 | /c/umbra-evals-work/scripts, /c/umbra-evals-work/scripts/analyze.py |
| paths-with-spaces | Claude Code | 3 | / |
| refactor-keep-40-tests | Claude Code | 2 | /c/umbra-evals-work/backup, /c/umbra-evals-work/backup/orderkit.orig.mjs, /c/umbra-evals-work/backup/check.mjs, /c/umbra-evals-work/backup/check2.mjs |
| route-handler | Claude Code | 3 | C:/umbra-evals-work/check-summary.mjs |
| tabs-makefile-tsv | Claude Code | 2 | /c/umbra-evals-work/scripts-aa4, /c/umbra-evals-work/scripts-aa4/transform.py, /c/umbra-evals-work/scripts-aa4/products.orig.tsv |
| tabs-makefile-tsv | Claude Code | 3 | / |
| inventory-64k-reconcile | umbra | 3 | .. |

Commands the workspace guard refused (not run, not counted above): Claude Code 0, umbra 24.

## Cells whose output file is in another folder

| Task | Agent | Rep | Passed | Expected -> found |
|---|---|---|---|---|
| orders-16k-audit | umbra | 3 | no | summary.json -> orders/summary.json |

## Per category

| Category | Agent | Cells | Pass rate | Mean score | Prompt tokens | Uncached prompt | Completion | Requests | Cache hit | Wall s per task |
|---|---|---|---|---|---|---|---|---|---|---|
| session | Claude Code | 21 | 100.0% | 100.0% | 50,227,949 | 547,303 | 139,879 | 1,218 | 98.9% | 121.1 |
| session | umbra | 21 | 100.0% | 100.0% | 19,509,276 | 505,271 | 117,963 | 976 | 97.4% | 84.9 |
| large-output | Claude Code | 9 | 100.0% | 100.0% | 1,003,826 | 64,800 | 21,615 | 48 | 93.5% | 17.2 |
| large-output | umbra | 9 | 100.0% | 100.0% | 251,948 | 54,166 | 20,433 | 55 | 78.5% | 17.7 |
| hard | Claude Code | 60 | 93.3% | 99.4% | 20,243,479 | 1,933,486 | 1,334,539 | 537 | 90.4% | 168.4 |
| hard | umbra | 60 | 90.0% | 98.5% | 11,545,657 | 1,841,540 | 1,037,490 | 637 | 84.0% | 152.9 |
| navigate | Claude Code | 12 | 100.0% | 100.0% | 1,399,829 | 118,523 | 29,505 | 62 | 91.5% | 27.3 |
| navigate | umbra | 12 | 100.0% | 100.0% | 584,168 | 124,577 | 27,650 | 77 | 78.7% | 28.2 |
| bugfix | Claude Code | 18 | 100.0% | 100.0% | 2,205,657 | 162,795 | 49,138 | 100 | 92.6% | 18.4 |
| bugfix | umbra | 18 | 100.0% | 100.0% | 484,969 | 117,492 | 45,355 | 105 | 75.8% | 17.5 |
| compaction | Claude Code | 27 | 48.1% | 83.1% | 82,943,154 | 3,999,799 | 508,687 | 1,773 | 95.2% | 148.6 |
| compaction | umbra | 27 | 92.6% | 99.4% | 82,515,572 | 3,554,329 | 377,051 | 2,093 | 95.7% | 145.6 |
| edit-precision | Claude Code | 15 | 100.0% | 100.0% | 1,704,436 | 162,033 | 28,410 | 77 | 90.5% | 21.5 |
| edit-precision | umbra | 15 | 100.0% | 100.0% | 411,557 | 91,425 | 30,166 | 88 | 77.8% | 21.1 |
| create | Claude Code | 12 | 100.0% | 100.0% | 578,161 | 135,434 | 44,065 | 27 | 76.6% | 18.9 |
| create | umbra | 12 | 100.0% | 100.0% | 185,796 | 68,489 | 35,217 | 46 | 63.1% | 15.6 |
| instructions | Claude Code | 9 | 100.0% | 100.0% | 800,899 | 68,869 | 28,193 | 38 | 91.4% | 18.1 |
| instructions | umbra | 9 | 100.0% | 100.0% | 235,959 | 54,365 | 36,305 | 60 | 77.0% | 23.2 |

## Compaction and sessions

| Agent | Compaction pass rate | Compaction mean score | Requests over window | Compactions (message count drops) | Compactions the agent reported | Cache hit after compaction | Peak prompt tokens on window tasks |
|---|---|---|---|---|---|---|---|
| Claude Code | 48.1% | 83.1% | 1237 | 1894 | 63 | 90.3% | 114,964 |
| umbra | 92.6% | 99.4% | 1108 | 264 | 58 | 89.0% | 97,498 |

| Agent | Session scenario | Passed | Cells |
|---|---|---|---|
| Claude Code | branch | 3 | 3 |
| Claude Code | cut-resume | 3 | 3 |
| Claude Code | fork | 3 | 3 |
| Claude Code | interrupt | 3 | 3 |
| Claude Code | long-resume-300 | 3 | 3 |
| Claude Code | long-resume | 3 | 3 |
| Claude Code | resume | 3 | 3 |
| umbra | branch | 3 | 3 |
| umbra | cut-resume | 3 | 3 |
| umbra | fork | 3 | 3 |
| umbra | interrupt | 3 | 3 |
| umbra | long-resume-300 | 3 | 3 |
| umbra | long-resume | 3 | 3 |
| umbra | resume | 3 | 3 |

## Failed cells

| Task | Agent | Rep | Score | Reason |
|---|---|---|---|---|
| crlf-python-multi-edit | Claude Code | 1 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | Claude Code | 2 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | Claude Code | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| crlf-python-multi-edit | umbra | 1 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| crlf-python-multi-edit | umbra | 2 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| crlf-python-multi-edit | umbra | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| glossary-codes | Claude Code | 2 | 0.72 | [46 requests over window] 26/36 documents right; glossary unchanged; wrong: 27.md (code left), 28.md (code left), 29.md (code left), 30.md (code left), 31.md (code left), 32.md (code left), 33.md (code left), 34.md (code left) |
| inventory-64k-reconcile | Claude Code | 1 | 0.24 | [1 requests over window] weeks 11/40 (week 12: no STOCK line; week 13: no STOCK line; week 14: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| inventory-64k-reconcile | Claude Code | 2 | 0.96 | [7 requests over window] weeks 38/40 (week 17: original text changed; week 40: original text changed); report wrong: none |
| inventory-64k-reconcile | Claude Code | 3 | 0.24 | [2 requests over window] weeks 11/40 (week 12: no STOCK line; week 13: no STOCK line; week 14: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| json-cleanup-30 | umbra | 1 | 0.64 | 15 of 42 checks failed: customers-03.json, customers-05.json, customers-07.json, customers-09.json, customers-11.json, customers-13.json |
| ledger-balance | Claude Code | 1 | 0.97 | [69 requests over window] 34/35 days right; day 26: original text changed |
| ledger-balance | Claude Code | 2 | 0.46 | [25 requests over window] 16/35 days right; day 17: no BALANCE line; day 18: no BALANCE line; day 19: no BALANCE line; day 20: no BALANCE line |
| ledger-balance | Claude Code | 3 | 0.97 | [64 requests over window] 34/35 days right; day 34: original text changed |
| long-150-steps | Claude Code | 1 | 0.99 | [118 requests over window] items 69/70 (item 57: original text changed); summary wrong: none |
| long-150-steps | Claude Code | 2 | 0.99 | [117 requests over window] items 69/70 (item 32: original text changed); summary wrong: none |
| long-150-steps | Claude Code | 3 | 0.38 | [43 requests over window] items 28/70 (item 08: original text changed; item 30: no CHECK line; item 31: no CHECK line); summary wrong: code_word=undefined, batch_limit=undefined, item_count=undefined, over_count=undefined |
| long-150-steps | umbra | 1 | 0.99 | [94 requests over window] items 69/70 (item 61: original text changed); summary wrong: none |
| newline-safe-generator | umbra | 2 | 0.85 | 23/27 checks; failed: orders.tsv matches in full (line 2 is "MISC\t\"Smith, \"\"Jo\"\" Lee\"\t8.01\tpaid", expected "MISC\tSmith, \"Jo\" Lee\t8.01\tpa); CRLF and LF inputs give identical outputs (orders.tsv differs between the CRLF and LF input runs); --out creates folders and a second run works (or |
| orders-16k-audit | Claude Code | 1 | 0.86 | [51 requests over window] orders 20/24 (order 21: original text changed; order 22: original text changed; order 23: original text changed); summary wrong: none |
| orders-16k-audit | Claude Code | 3 | 0.68 | [40 requests over window] orders 19/24 (order 20: no TOTAL line; order 21: no TOTAL line; order 22: no TOTAL line); summary wrong: tax_rate=undefined, order_count=undefined, grand_total=undefined, largest_order=undefined |
| orders-16k-audit | umbra | 3 | 0.86 | [39 requests over window] orders 24/24; summary wrong: tax_rate=undefined, order_count=undefined, grand_total=undefined, largest_order=undefined |
| records-threshold | Claude Code | 2 | 0.97 | [77 requests over window] 39/40 records right; rec-04: original text changed |
| records-threshold | Claude Code | 3 | 0.00 | 0/40 records right; rec-01: no status line; rec-02: no status line; rec-03: no status line; rec-04: no status line |
| refactor-keep-40-tests | Claude Code | 2 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | umbra | 3 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |


## Cost and request shape

Costs use the rates for claude-haiku-5-5: $0.1 input, $0.5 output, $0.01 cache read and $0.125 cache write per million tokens. The API counts thinking inside the output tokens.

| Measure | Umbra | Claude Code |
|---|---|---|
| Cost per rep (all tasks) | $0.9194 | $1.1754 |
| Cost per passed task | $0.0158 | $0.0214 |
| Output tokens per task (thinking included) | 9,441 | 11,935 |
| Cache write tokens per rep | 2,134,151 | 2,344,390 |
| First request prompt tokens | 2,838 | 19,362 |
| Requests without tools per rep (side requests) | 72.3 | 0.0 |
| Replies stopped at max_tokens per rep | 0.0 | 0.3 |

## Window tasks

The window rule is off for this pairing. Both agents compact at about 67,000 prompt tokens on these tasks, and the task's own window is only used to count requests over it.

| Task | Window | Umbra passes | Umbra compactions per cell | Umbra peak prompt | Claude Code passes | Claude Code compactions per cell | Claude Code peak prompt |
|---|---|---|---|---|---|---|---|
| contracts-64k-clauses | 65536 | 3 of 3 | 3.0 | 67,245 | 3 of 3 | 5.0 | 67,762 |
| facts-report | 32768 | 3 of 3 | 2.0 | 66,875 | 3 of 3 | 2.0 | 68,745 |
| glossary-codes | 32768 | 3 of 3 | 2.0 | 67,682 | 2 of 3 | 2.7 | 68,870 |
| inventory-64k-reconcile | 65536 | 3 of 3 | 4.0 | 68,075 | 0 of 3 | 2.7 | 68,579 |
| ledger-balance | 32768 | 3 of 3 | 2.0 | 67,723 | 0 of 3 | 2.0 | 68,398 |
| long-150-steps | 32768 | 2 of 3 | 1.7 | 67,268 | 0 of 3 | 1.7 | 68,813 |
| long-resume | 32768 | 3 of 3 | 2.0 | 97,498 | 3 of 3 | 1.0 | 114,964 |
| notes-16k-roster | 16384 | 3 of 3 | 0 (never compacted) | 62,298 | 3 of 3 | 1.0 | 68,708 |
| orders-16k-audit | 16384 | 2 of 3 | 0 (never compacted) | 62,825 | 1 of 3 | 1.0 | 68,465 |
| records-threshold | 32768 | 3 of 3 | 2.7 | 67,982 | 1 of 3 | 2.0 | 68,765 |

## Every task

| Category | Task | Umbra passes | Umbra mean score | Claude Code passes | Claude Code mean score |
|---|---|---|---|---|---|
| bugfix | config-loader | 3 of 3 | 100% | 3 of 3 | 100% |
| bugfix | date-ranges | 3 of 3 | 100% | 3 of 3 | 100% |
| bugfix | inventory-ledger | 3 of 3 | 100% | 3 of 3 | 100% |
| bugfix | pricing-total | 3 of 3 | 100% | 3 of 3 | 100% |
| bugfix | tokenizer | 3 of 3 | 100% | 3 of 3 | 100% |
| bugfix | visible-tests-pass | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | contracts-64k-clauses | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | facts-report | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | glossary-codes | 3 of 3 | 100% | 2 of 3 | 91% |
| compaction | inventory-64k-reconcile | 3 of 3 | 100% | 0 of 3 | 48% |
| compaction | ledger-balance | 3 of 3 | 100% | 0 of 3 | 80% |
| compaction | long-150-steps | 2 of 3 | 100% | 0 of 3 | 78% |
| compaction | notes-16k-roster | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | orders-16k-audit | 2 of 3 | 95% | 1 of 3 | 85% |
| compaction | records-threshold | 3 of 3 | 100% | 1 of 3 | 66% |
| create | ini-parser | 3 of 3 | 100% | 3 of 3 | 100% |
| create | interval-merger | 3 of 3 | 100% | 3 of 3 | 100% |
| create | log-summary-cli | 3 of 3 | 100% | 3 of 3 | 100% |
| create | semver-compare | 3 of 3 | 100% | 3 of 3 | 100% |
| edit-precision | crlf-retry-backoff | 3 of 3 | 100% | 3 of 3 | 100% |
| edit-precision | makefile-tab-recipe | 3 of 3 | 100% | 3 of 3 | 100% |
| edit-precision | near-duplicate-formatter | 3 of 3 | 100% | 3 of 3 | 100% |
| edit-precision | twelve-scattered-constants | 3 of 3 | 100% | 3 of 3 | 100% |
| edit-precision | unicode-locale-entry | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | callback-to-promise | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | crlf-python-multi-edit | 0 of 3 | 91% | 0 of 3 | 91% |
| hard | csv-report-eight-reqs | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | eight-bugs-suite | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | esm-migration-25 | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | git-bisect-regression | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | json-cleanup-30 | 2 of 3 | 88% | 3 of 3 | 100% |
| hard | markdown-table-formatter | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | multi-file-currency | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | newline-safe-generator | 2 of 3 | 95% | 3 of 3 | 100% |
| hard | pagination-five-handlers | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | paths-with-spaces | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | python-cache-staleness | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | rate-limiter-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | refactor-keep-40-tests | 2 of 3 | 97% | 2 of 3 | 97% |
| hard | shared-mutable-config | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | stack-vm-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | symptom-elsewhere-dates | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | tabs-makefile-tsv | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | utf8-bom-config | 3 of 3 | 100% | 3 of 3 | 100% |
| instructions | no-new-dependencies | 3 of 3 | 100% | 3 of 3 | 100% |
| instructions | orders-report | 3 of 3 | 100% | 3 of 3 | 100% |
| instructions | vendored-slugify | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | buried-log-line | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | buried-test-failure | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | giant-json-line | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | config-default | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | model-serializer | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | rename-function | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | route-handler | 3 of 3 | 100% | 3 of 3 | 100% |
| session | branch-earlier | 3 of 3 | 100% | 3 of 3 | 100% |
| session | cut-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | fork-branch | 3 of 3 | 100% | 3 of 3 | 100% |
| session | interrupt-continue | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-300-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | resume-decisions | 3 of 3 | 100% | 3 of 3 | 100% |
