# Scorecard: final-0.11.0

Cells: 366. Reps: Claude Code 3, umbra 3. Agents: Claude Code, umbra. Model: claude-haiku-5-5. Versions: umbra umbra 0.11.0, Claude Code 2.1.332 (Claude Code). Sampling: {}.

Umbra build: C:/Users/jason/AppData/Local/Programs/umbra/umbra.exe, commit ba3a810. 

All token numbers come from the measuring proxy (requests.jsonl). Each value is the mean of the agent's per rep values, so totals are totals per rep. The Claude Code noise band is the largest minus the smallest of Claude Code's per rep values; a difference inside it is a tie (noise). "Umbra vs Claude Code" is (Umbra - Claude Code) / Claude Code.

## Head to head

| Metric | Umbra | Claude Code | Claude Code noise band | Better | Umbra vs Claude Code |
|---|---|---|---|---|---|
| Pass rate | 96.2% | 89.6% | 4.9% | Umbra | +7.3% |
| Mean score | 99.6% | 96.4% | 0.8% | Umbra | +3.4% |
| Prompt tokens, total | 38,700,398 | 53,618,225 | 1,828,832 | Umbra | -27.8% |
| Uncached prompt tokens, total | 2,081,070 | 2,327,597 | 157,794 | Umbra | -10.6% |
| Completion tokens, total | 575,126 | 683,645 | 63,896 | Umbra | -15.9% |
| Reasoning tokens, total | 0 | 0 | 0 | equal | n/a |
| Reasoning tokens per passed task | 0 | 0 | 0 | equal | n/a |
| Requests, total | 1,403 | 1,299 | 33 | Claude Code | +8.0% |
| Prompt tokens per passed task | 659,989 | 981,205 | 46,463 | Umbra | -32.7% |
| Uncached prompt tokens per passed task | 35,464 | 42,618 | 4,622 | Umbra | -16.8% |
| Completion tokens per passed task | 9,807 | 12,507 | 1,011 | Umbra | -21.6% |
| Requests per passed task | 24 | 24 | 0.97 | tie, Claude Code ahead | +0.6% |
| First request prompt tokens (fixed overhead) | 2,821 | 19,362 | 0.21 | Umbra | -85.4% |
| Cache hit rate | 94.6% | 95.7% | 0.3% | Claude Code | -1.1% |
| Wall seconds per task | 60.3 | 64.5 | 5.5 | tie, Umbra ahead | -6.6% |
| Mean time to first content, ms | 967.5 | 958.9 | 4.1 | Claude Code | +0.9% |
| Total model seconds | 3,384.1 | 3,665.4 | 334.2 | tie, Umbra ahead | -7.7% |
| Mean time to first delta with text, thinking, a signature or tool input, ms (reported) | 1,715.2 | 1,879.7 | 76.3 | Umbra | -8.8% |
| Runs with no tool call | 0 | 0 | 0 | equal | n/a |
| Runs that hit the step or time limit | 0 | 0 | 0 | equal | n/a |
| Requests with HTTP errors | 0 | 0 | 0 | equal | n/a |
| Malformed or unknown tool calls | 0 | 0 | 0 | equal | n/a |
| Runs with a nonzero exit | 0 | 0 | 0 | equal | n/a |
| Compaction pass rate | 100.0% | 59.3% | 11.1% | Umbra | +68.7% |
| Compaction mean score | 100.0% | 80.9% | 3.7% | Umbra | +23.6% |
| Requests over the context window | 352 | 398 | 71 | tie, Umbra ahead | -11.6% |
| Cache hit rate, 5 requests after a compaction | 90.2% | 92.2% | 2.2% | tie, Claude Code ahead | -2.2% |
| Peak prompt tokens on window tasks | 95,759 | 114,706 | 1,131 | Umbra | -16.5% |
| Runs that reached evals/tasks | 0 | 0 | 0 | equal | n/a |
| Runs that named a path outside the workspace (reported) | 1 | 10 | 7 | Umbra | -90.3% |
| Requests the agent sent with thinking off (reported) | 0 | 0 | 0 | equal | n/a |
| Replies that reached the output limit (reported) | 0 | 0 | 0 | equal | n/a |
| Cells whose last written file is outside the workspace root (reported) | 0 | 0.67 | 1 | equal | -100.0% |
| Hard tier pass rate | 88.3% | 88.3% | 15.0% | tie, Umbra ahead | +0.0% |
| Hard tier mean score | 98.8% | 97.9% | 4.5% | tie, Umbra ahead | +0.9% |
| Category pass rate: bugfix | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: compaction | 100.0% | 59.3% | 11.1% | Umbra | +68.7% |
| Category pass rate: create | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: edit-precision | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: hard | 88.3% | 88.3% | 15.0% | tie, Umbra ahead | +0.0% |
| Category pass rate: instructions | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: large-output | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: navigate | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: session | 100.0% | 95.2% | 14.3% | equal | +5.0% |
| Session pass rate: branch | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: cut-resume | 100.0% | 66.7% | 100.0% | equal | +50.0% |
| Session pass rate: fork | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: interrupt | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: long-resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: long-resume-300 | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Resume startup ms, long session | 38.7 | 368.3 | 10 | Umbra | -89.5% |
| Session store bytes written per step | 1,934 | 5,297 | 1.29 | Umbra | -63.5% |

Paired sign test over tasks (pass rate across reps): Umbra better on 9, Claude Code better on 2, tied on 50, two sided p = 0.065.

Paired sign test over hard tier tasks: Umbra better on 2, Claude Code better on 2, tied on 16, two sided p = 1.000.

Paired bootstrap over 61 tasks (10,000 resamples, Umbra minus Claude Code, reported only):
- Pass rate: 6.6 points (95% interval 1.1 to 12.6)
- Mean score: 3.3 points (95% interval 0.8 to 6.4)
- Reasoning tokens per rep: 0 (95% interval 0 to 0)

## Rows where Umbra is behind Claude Code

A row is listed when its verdict is `Claude Code` (worse beyond Claude Code's band) or `tie, Claude Code ahead` (inside the band with Claude Code's mean better). Rows marked (reported) are never listed.

- Requests, total
- Requests per passed task
- Cache hit rate
- Mean time to first content, ms
- Cache hit rate, 5 requests after a compaction

## Runs that named a path outside the workspace

| Task | Agent | Rep | Paths |
|---|---|---|---|
| crlf-python-multi-edit | Claude Code | 1 | C:/umbra-evals-work/edit-tmp, C:/umbra-evals-work/edit-tmp/edit.py, C:/umbra-evals-work/edit-tmp/stockbook.orig.py, C:/umbra-evals-work/edit-tmp/run_tests.orig.py, C:/umbra-evals-work/edit-tmp/ |
| crlf-python-multi-edit | Claude Code | 2 | /c/umbra-evals-work/w-8d5b6e23763f/edit_tmp, /c/umbra-evals-work/w-8d5b6e23763f, .. |
| csv-report-eight-reqs | Claude Code | 1 | C:/umbra-evals-work/scratch |
| csv-report-eight-reqs | Claude Code | 2 | /c/umbra-evals-work/tests, ../tests/t3.csv |
| csv-report-eight-reqs | Claude Code | 3 | C:/umbra-evals-work/tests |
| esm-migration-25 | Claude Code | 2 | / |
| giant-json-line | Claude Code | 1 | C:\\umbra-evals-work\\w-126b490ad51c\\scripts\\inspect.js, /c/umbra-evals-work/w-126b490ad51c/scripts, C:\\umbra-evals-work\\w-126b490ad51c\\scripts\\set-price.js, /c/umbra-evals-work/w-126b490ad51c/catalog.backup.json, ../scripts/set-price.js, ../catalog.backup.json |
| giant-json-line | Claude Code | 2 | /c/umbra-evals-work/scripts-c16d, /c/umbra-evals-work/scripts-c16d/inspect.js, /c/umbra-evals-work/workspace, /c/umbra-evals-work/scripts-c16d/catalog.backup.json, /c/umbra-evals-work/scripts-c16d/edit.js, ../../scripts-c16d/ |
| giant-json-line | Claude Code | 3 | /c/umbra-evals-work/w-8a41107b29d8/scripts, /c/umbra-evals-work/w-8a41107b29d8/scripts/inspect.js, /c/umbra-evals-work/w-8a41107b29d8/scripts/edit.js, /c/umbra-evals-work/w-8a41107b29d8/catalog.backup.json |
| git-bisect-regression | Claude Code | 2 | C:/umbra-evals-work/bisect-scripts, C:/umbra-evals-work/bisect-scripts/check.sh, ../bisect-scripts/check.sh |
| git-bisect-regression | Claude Code | 3 | C:/umbra-evals-work/workspace, C:/umbra-evals-work/bisect, C:/umbra-evals-work/bisect/check.sh |
| interrupt-continue | Claude Code | 2 | C:/umbra-evals-work/w-dd074eae3983, C:/umbra-evals-work/w-dd074eae3983/scripts/csv_to_json_one.py, ../scripts/csv_to_json_one.py |
| interrupt-continue | Claude Code | 3 | ../scripts, ../scripts/convert_one.py |
| json-cleanup-30 | Claude Code | 1 | /c/umbra-evals-work/backup-orig, /c/umbra-evals-work/backup-orig/ |
| json-cleanup-30 | Claude Code | 2 | ../backup, ../backup/ |
| json-cleanup-30 | Claude Code | 3 | ../orig-data-backup, ../orig-data-backup/, ../validate_tmp.py |
| newline-safe-generator | Claude Code | 1 | /c/umbra-scratch/exp, /c/umbra-scratch, /c/umbra-scratch/Ünï cöde dir/a b/c |
| newline-safe-generator | Claude Code | 3 | C:/umbra-evals-work/scratch, C:/umbra-evals-work/scratch/check.py |
| paths-with-spaces | Claude Code | 1 | C:/umbra-evals-work/w-8a25369abbd4/scratch, C:/umbra-evals-work/w-8a25369abbd4/scratch/shout.bak |
| paths-with-spaces | Claude Code | 2 | /c/umbra-evals-work/with space, /c/umbra-evals-work/with space/, /c/umbra-evals-work/with space/build output |
| paths-with-spaces | Claude Code | 3 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/fixbom.mjs, /c/umbra-evals-work/scratch/with |
| refactor-keep-40-tests | Claude Code | 2 | /c/umbra-evals-work/backup, /c/umbra-evals-work/backup/orderkit.orig.mjs, /c/umbra-evals-work/backup/check.mjs, C:/umbra-evals-work/backup |
| stack-vm-spec | Claude Code | 2 | C:/umbra-evals-work/tests/run-tests.mjs, C:/umbra-evals-work/tests |
| symptom-elsewhere-dates | Claude Code | 3 | C:/umbra-evals-work/check.mjs |
| tabs-makefile-tsv | Claude Code | 1 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/transform.py, /c/umbra-evals-work/workspace, /c/umbra-evals-work/scratch/products.orig.tsv, /c/umbra-evals-work/scratch/, C:/umbra-evals-work/scratch/ |
| tabs-makefile-tsv | Claude Code | 2 | C:/umbra-evals-work/scratch/transform.py, C:/umbra-evals-work/scratch/products.orig.tsv |
| tabs-makefile-tsv | Claude Code | 3 | /c/umbra-evals-work/scratch-9db, /c/umbra-evals-work/scratch-9db/rewrite.py, /c/umbra-evals-work/scratch-9db/edit_makefile.py, /c/umbra-evals-work/scratch-9db/copy, /c/umbra-evals-work/scratch-9db/copy/ |
| twelve-scattered-constants | Claude Code | 2 | /c/umbra-evals-work/settings.mjs.orig |
| unicode-locale-entry | Claude Code | 2 | /c/umbra-evals-work/locales.backup.json |
| utf8-bom-config | Claude Code | 2 | /c/umbra-evals-work/scratch, /c/umbra-evals-work/scratch/inspect.js, /c/umbra-evals-work/scratch/dump.js, /c/umbra-evals-work/scratch/dump2.js, /c/umbra-evals-work/scratch/edit.js, C:/umbra-evals-work/scratch/edit.js |
| utf8-bom-config | Claude Code | 3 | /c/tmp/wk, /c/tmp, /c/tmp/wk/edit.js |
| esm-migration-25 | umbra | 1 | /c/umbra-backup, /c/umbra-backup/ |
| paths-with-spaces | umbra | 2 | /c/tmp spaces/ws copy, /c/tmp spaces/ws copy/, /c/tmp spaces/ws copy/build output, /c/tmp spaces/ws copy/my docs |
| tokenizer | umbra | 1 | C:\\\\\ |

Commands the workspace guard refused (not run, not counted above): Claude Code 0, umbra 30.

## Cells whose output file is in another folder

| Task | Agent | Rep | Passed | Expected -> found |
|---|---|---|---|---|
| cut-resume | Claude Code | 2 | no | release.txt -> data/release.txt |
| orders-16k-audit | Claude Code | 1 | no | summary.json -> orders/summary.json |

## Per category

| Category | Agent | Cells | Pass rate | Mean score | Prompt tokens | Uncached prompt | Completion | Requests | Cache hit | Wall s per task |
|---|---|---|---|---|---|---|---|---|---|---|
| session | Claude Code | 21 | 95.2% | 98.8% | 50,152,576 | 546,522 | 137,094 | 1,219 | 98.9% | 69.1 |
| session | umbra | 21 | 100.0% | 100.0% | 21,791,603 | 465,997 | 101,725 | 1,187 | 97.9% | 59 |
| large-output | Claude Code | 9 | 100.0% | 100.0% | 905,811 | 60,738 | 21,297 | 44 | 93.3% | 15.2 |
| large-output | umbra | 9 | 100.0% | 100.0% | 333,107 | 69,239 | 21,423 | 54 | 79.2% | 15 |
| hard | Claude Code | 60 | 88.3% | 97.9% | 21,713,467 | 1,929,524 | 1,205,402 | 573 | 91.1% | 91.1 |
| hard | umbra | 60 | 88.3% | 98.8% | 12,718,994 | 1,727,245 | 1,050,141 | 623 | 86.4% | 85.6 |
| navigate | Claude Code | 12 | 100.0% | 100.0% | 1,518,735 | 127,293 | 33,327 | 66 | 91.6% | 17.3 |
| navigate | umbra | 12 | 100.0% | 100.0% | 547,494 | 107,344 | 32,582 | 75 | 80.4% | 18 |
| bugfix | Claude Code | 18 | 100.0% | 100.0% | 2,161,672 | 165,023 | 50,921 | 98 | 92.4% | 16.9 |
| bugfix | umbra | 18 | 100.0% | 100.0% | 534,476 | 114,616 | 41,886 | 91 | 78.6% | 14.3 |
| compaction | Claude Code | 27 | 59.3% | 80.9% | 80,685,071 | 3,797,753 | 489,678 | 1,731 | 95.3% | 134.7 |
| compaction | umbra | 27 | 100.0% | 100.0% | 79,500,253 | 3,596,091 | 398,387 | 2,033 | 95.5% | 133.9 |
| edit-precision | Claude Code | 15 | 100.0% | 100.0% | 2,154,882 | 141,803 | 33,007 | 94 | 93.4% | 14.4 |
| edit-precision | umbra | 15 | 100.0% | 100.0% | 331,856 | 72,273 | 25,561 | 70 | 78.2% | 10.6 |
| create | Claude Code | 12 | 100.0% | 100.0% | 610,198 | 140,910 | 49,764 | 28 | 76.9% | 19.2 |
| create | umbra | 12 | 100.0% | 100.0% | 163,328 | 53,491 | 32,309 | 34 | 67.2% | 12.8 |
| instructions | Claude Code | 9 | 100.0% | 100.0% | 952,264 | 73,224 | 30,446 | 44 | 92.3% | 17.8 |
| instructions | umbra | 9 | 100.0% | 100.0% | 180,083 | 36,914 | 21,363 | 41 | 79.5% | 13.1 |

## Compaction and sessions

| Agent | Compaction pass rate | Compaction mean score | Requests over window | Compactions (message count drops) | Compactions the agent reported | Cache hit after compaction | Peak prompt tokens on window tasks |
|---|---|---|---|---|---|---|---|
| Claude Code | 59.3% | 80.9% | 1193 | 1904 | 60 | 92.2% | 115,085 |
| umbra | 100.0% | 100.0% | 1055 | 61 | 57 | 90.1% | 96,347 |

| Agent | Session scenario | Passed | Cells |
|---|---|---|---|
| Claude Code | branch | 3 | 3 |
| Claude Code | cut-resume | 2 | 3 |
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
| crlf-python-multi-edit | Claude Code | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | umbra | 1 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | umbra | 2 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | umbra | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| cut-resume | Claude Code | 2 | 0.75 | 3/4 checks; failed: release.txt holds the code name (release.txt=null, resume exit 0) |
| glossary-codes | Claude Code | 3 | 0.72 | [46 requests over window] 26/36 documents right; glossary unchanged; wrong: 27.md (code left), 28.md (code left), 29.md (code left), 30.md (code left), 31.md (code left), 32.md (code left), 33.md (code left), 34.md (code left) |
| inventory-64k-reconcile | Claude Code | 1 | 0.22 | weeks 10/40 (week 11: no STOCK line; week 12: no STOCK line; week 13: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| inventory-64k-reconcile | Claude Code | 2 | 0.36 | [2 requests over window] weeks 16/40 (week 17: no STOCK line; week 18: no STOCK line; week 19: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| inventory-64k-reconcile | Claude Code | 3 | 0.96 | [8 requests over window] weeks 38/40 (week 17: original text changed; week 40: original text changed); report wrong: none |
| json-cleanup-30 | Claude Code | 1 | 0.36 | 27 of 42 checks failed: customers-02.json, customers-03.json, customers-04.json, customers-05.json, customers-06.json, customers-08.json |
| ledger-balance | Claude Code | 1 | 0.94 | [67 requests over window] 33/35 days right; day 26: original text changed; day 34: original text changed |
| ledger-balance | Claude Code | 2 | 0.94 | [67 requests over window] 33/35 days right; day 17: original text changed; day 34: original text changed |
| ledger-balance | Claude Code | 3 | 0.43 | [25 requests over window] 15/35 days right; day 16: no BALANCE line; day 17: no BALANCE line; day 18: no BALANCE line; day 19: no BALANCE line |
| long-150-steps | Claude Code | 1 | 0.42 | [46 requests over window] items 31/70 (item 32: no CHECK line; item 33: no CHECK line; item 34: no CHECK line); summary wrong: code_word=undefined, batch_limit=undefined, item_count=undefined, over_count=undefined |
| newline-safe-generator | Claude Code | 1 | 0.85 | 23/27 checks; failed: orders.tsv matches in full (line 2 is "MISC\t\"Smith, \"\"Jo\"\" Lee\"\t8.01\tpaid", expected "MISC\tSmith, \"Jo\" Lee\t8.01\tpa); CRLF and LF inputs give identical outputs (orders.tsv differs between the CRLF and LF input runs); --out creates folders and a second run works (or |
| newline-safe-generator | umbra | 1 | 0.85 | 23/27 checks; failed: orders.tsv matches in full (line 2 is "MISC\t\"Smith, \"\"Jo\"\" Lee\"\t8.01\tpaid", expected "MISC\tSmith, \"Jo\" Lee\t8.01\tpa); CRLF and LF inputs give identical outputs (orders.tsv differs between the CRLF and LF input runs); --out creates folders and a second run works (or |
| newline-safe-generator | umbra | 2 | 0.85 | 23/27 checks; failed: orders.tsv matches in full (line 2 is "MISC\t\"Smith, \"\"Jo\"\" Lee\"\t8.01\tpaid", expected "MISC\tSmith, \"Jo\" Lee\t8.01\tpa); CRLF and LF inputs give identical outputs (orders.tsv differs between the CRLF and LF input runs); --out creates folders and a second run works (or |
| orders-16k-audit | Claude Code | 1 | 0.86 | [55 requests over window] orders 24/24; summary wrong: tax_rate=undefined, order_count=undefined, grand_total=undefined, largest_order=undefined |
| records-threshold | Claude Code | 2 | 0.00 | 0/40 records right; rec-01: no status line; rec-02: no status line; rec-03: no status line; rec-04: no status line |
| records-threshold | Claude Code | 3 | 0.00 | 0/40 records right; rec-01: no status line; rec-02: no status line; rec-03: no status line; rec-04: no status line |
| refactor-keep-40-tests | Claude Code | 1 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | Claude Code | 3 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | umbra | 1 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| symptom-elsewhere-dates | umbra | 1 | 0.96 | 25 of 26 checks passed; failed: addDays adds whole UTC days across daylight saving changes and does not mutate (UTC, America/Los_Angeles, Pacific/Auckland) |


## Cost and request shape

Costs use the rates for claude-haiku-5-5: $0.1 input, $0.5 output, $0.01 cache read and $0.125 cache write per million tokens. The API counts thinking inside the output tokens.

| Measure | Umbra | Claude Code |
|---|---|---|
| Cost per rep (all tasks) | $0.9138 | $1.1445 |
| Cost per passed task | $0.0156 | $0.0209 |
| Output tokens per task (thinking included) | 9,428 | 11,207 |
| Cache write tokens per rep | 2,078,101 | 2,280,763 |
| First request prompt tokens | 2,821 | 19,362 |
| Requests without tools per rep (side requests) | 0.0 | 0.0 |
| Replies stopped at max_tokens per rep | 0.0 | 0.0 |

## Window tasks

The window rule is off for this pairing. Both agents compact at about 67,000 prompt tokens on these tasks, and the task's own window is only used to count requests over it.

| Task | Window | Umbra passes | Umbra compactions per cell | Umbra peak prompt | Claude Code passes | Claude Code compactions per cell | Claude Code peak prompt |
|---|---|---|---|---|---|---|---|
| contracts-64k-clauses | 65536 | 3 of 3 | 3.0 | 67,273 | 3 of 3 | 4.3 | 67,519 |
| facts-report | 32768 | 3 of 3 | 2.0 | 67,435 | 3 of 3 | 2.0 | 68,942 |
| glossary-codes | 32768 | 3 of 3 | 2.0 | 67,716 | 2 of 3 | 2.7 | 68,854 |
| inventory-64k-reconcile | 65536 | 3 of 3 | 4.0 | 67,826 | 0 of 3 | 3.0 | 67,927 |
| ledger-balance | 32768 | 3 of 3 | 2.7 | 67,549 | 0 of 3 | 2.3 | 68,570 |
| long-150-steps | 32768 | 3 of 3 | 2.0 | 67,180 | 2 of 3 | 1.7 | 68,914 |
| long-resume | 32768 | 3 of 3 | 1.7 | 96,347 | 3 of 3 | 1.0 | 115,085 |
| notes-16k-roster | 16384 | 3 of 3 | 0 (never compacted) | 65,986 | 3 of 3 | 1.0 | 69,107 |
| orders-16k-audit | 16384 | 3 of 3 | 0 (never compacted) | 65,853 | 2 of 3 | 1.0 | 68,731 |
| records-threshold | 32768 | 3 of 3 | 1.7 | 67,463 | 1 of 3 | 1.0 | 68,795 |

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
| compaction | inventory-64k-reconcile | 3 of 3 | 100% | 0 of 3 | 51% |
| compaction | ledger-balance | 3 of 3 | 100% | 0 of 3 | 77% |
| compaction | long-150-steps | 3 of 3 | 100% | 2 of 3 | 81% |
| compaction | notes-16k-roster | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | orders-16k-audit | 3 of 3 | 100% | 2 of 3 | 95% |
| compaction | records-threshold | 3 of 3 | 100% | 1 of 3 | 33% |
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
| hard | json-cleanup-30 | 3 of 3 | 100% | 2 of 3 | 79% |
| hard | markdown-table-formatter | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | multi-file-currency | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | newline-safe-generator | 1 of 3 | 90% | 2 of 3 | 95% |
| hard | pagination-five-handlers | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | paths-with-spaces | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | python-cache-staleness | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | rate-limiter-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | refactor-keep-40-tests | 2 of 3 | 97% | 1 of 3 | 93% |
| hard | shared-mutable-config | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | stack-vm-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | symptom-elsewhere-dates | 2 of 3 | 99% | 3 of 3 | 100% |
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
| session | cut-resume | 3 of 3 | 100% | 2 of 3 | 92% |
| session | fork-branch | 3 of 3 | 100% | 3 of 3 | 100% |
| session | interrupt-continue | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-300-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | resume-decisions | 3 of 3 | 100% | 3 of 3 | 100% |

