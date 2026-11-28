# Scorecard: haiku-umbra-vs-cc-1

Cells: 366. Reps: Claude Code 3, umbra 3. Agents: Claude Code, umbra. Model: claude-haiku-5-5. Versions: umbra umbra 0.10.0, Claude Code 2.1.332 (Claude Code). Sampling: {}.

Umbra build: umbra, commit c3cd514. 

All token numbers come from the measuring proxy (requests.jsonl). Each value is the mean of the agent's per rep values, so totals are totals per rep. The Claude Code noise band is the largest minus the smallest of Claude Code's per rep values; a difference inside it is a tie (noise). "Umbra vs Claude Code" is (Umbra - Claude Code) / Claude Code.

## Head to head

| Metric | Umbra | Claude Code | Claude Code noise band | Better | Umbra vs Claude Code |
|---|---|---|---|---|---|
| Pass rate | 94.0% | 88.0% | 3.3% | Umbra | +6.8% |
| Mean score | 98.6% | 97.3% | 2.3% | tie, Umbra ahead | +1.3% |
| Prompt tokens, total | 39,876,543 | 79,446,507 | 7,905,646 | Umbra | -49.8% |
| Uncached prompt tokens, total | 2,547,871 | 4,578,017 | 1,958,105 | Umbra | -44.3% |
| Completion tokens, total | 776,246 | 1,009,971 | 95,756 | Umbra | -23.1% |
| Reasoning tokens, total | 0 | 0 | 0 | equal | n/a |
| Reasoning tokens per passed task | 0 | 0 | 0 | equal | n/a |
| Requests, total | 1,400 | 1,424 | 126 | tie, Umbra ahead | -1.7% |
| Prompt tokens per passed task | 696,505 | 1,480,597 | 149,163 | Umbra | -53.0% |
| Uncached prompt tokens per passed task | 44,606 | 85,419 | 36,945 | Umbra | -47.8% |
| Completion tokens per passed task | 13,560 | 18,823 | 1,807 | Umbra | -28.0% |
| Requests per passed task | 24 | 27 | 2 | tie, Umbra ahead | -8.0% |
| First request prompt tokens (fixed overhead) | 2,667 | 35,392 | 0 | Umbra | -92.5% |
| Cache hit rate | 93.6% | 94.3% | 1.9% | tie, Claude Code ahead | -0.7% |
| Wall seconds per task | 77.5 | 90.6 | 7.7 | Umbra | -14.4% |
| Mean time to first content, ms | 3,035.9 | 994.3 | 48.6 | Claude Code | +205.3% |
| Total model seconds | 4,233.3 | 5,035 | 521.7 | Umbra | -15.9% |
| Runs with no tool call | 0 | 0 | 0 | equal | n/a |
| Runs that hit the step or time limit | 1 | 0 | 0 | Claude Code | n/a |
| Requests with HTTP errors | 0 | 0 | 0 | equal | n/a |
| Malformed or unknown tool calls | 0 | 0 | 0 | equal | n/a |
| Runs with a nonzero exit | 1 | 0 | 0 | Claude Code | n/a |
| Compaction pass rate | 88.9% | 51.9% | 33.3% | Umbra | +71.4% |
| Compaction mean score | 97.4% | 85.5% | 12.7% | tie, Umbra ahead | +13.9% |
| Requests over the context window | 409 | 538 | 119 | Umbra | -24.0% |
| Cache hit rate, 5 requests after a compaction | 78.3% | 94.9% | 0.9% | Claude Code | -17.5% |
| Peak prompt tokens on window tasks | 95,094 | 131,088 | 2,153 | Umbra | -27.5% |
| Runs that reached evals/tasks | 0 | 0 | 0 | equal | n/a |
| Runs that named a path outside the workspace (reported) | 1 | 9 | 3 | Umbra | -88.5% |
| Requests the agent sent with thinking off (reported) | 0 | 0 | 0 | equal | n/a |
| Replies that reached the output limit (reported) | 3 | 0 | 0 | Claude Code | n/a |
| Cells whose last written file is outside the workspace root (reported) | 0 | 1 | 1 | tie, Umbra ahead | -50.0% |
| Hard tier pass rate | 90.0% | 88.3% | 5.0% | tie, Umbra ahead | +1.9% |
| Hard tier mean score | 99.0% | 99.0% | 0.2% | tie, Claude Code ahead | -0.0% |
| Category pass rate: bugfix | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: compaction | 88.9% | 51.9% | 33.3% | Umbra | +71.4% |
| Category pass rate: create | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: edit-precision | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: hard | 90.0% | 88.3% | 5.0% | tie, Umbra ahead | +1.9% |
| Category pass rate: instructions | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: large-output | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Category pass rate: navigate | 100.0% | 91.7% | 25.0% | equal | +9.1% |
| Category pass rate: session | 90.5% | 95.2% | 14.3% | tie, Claude Code ahead | -5.0% |
| Session pass rate: branch | 66.7% | 100.0% | 0.0% | Claude Code | -33.3% |
| Session pass rate: cut-resume | 100.0% | 66.7% | 100.0% | equal | +50.0% |
| Session pass rate: fork | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: interrupt | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: long-resume | 66.7% | 100.0% | 0.0% | Claude Code | -33.3% |
| Session pass rate: long-resume-300 | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Session pass rate: resume | 100.0% | 100.0% | 0.0% | equal | +0.0% |
| Resume startup ms, long session | 40.3 | 1,636.7 | 2,094 | tie, Umbra ahead | -97.5% |
| Session store bytes written per step | 1,348 | 5,816 | 1 | Umbra | -76.8% |

Paired sign test over tasks (pass rate across reps): Umbra better on 9, Claude Code better on 3, tied on 49, two sided p = 0.146.

Paired sign test over hard tier tasks: Umbra better on 2, Claude Code better on 1, tied on 17, two sided p = 1.000.

Paired bootstrap over 61 tasks (10,000 resamples, Umbra minus Claude Code, reported only):
- Pass rate: 6.0 points (95% interval 0.5 to 12.0)
- Mean score: 1.3 points (95% interval -1.0 to 4.0)
- Reasoning tokens per rep: 0 (95% interval 0 to 0)

## Rows where Umbra is behind Claude Code

A row is listed when its verdict is `Claude Code` (worse beyond Claude Code's band) or `tie, Claude Code ahead` (inside the band with Claude Code's mean better). Rows marked (reported) are never listed.

- Cache hit rate
- Mean time to first content, ms
- Runs that hit the step or time limit
- Runs with a nonzero exit
- Cache hit rate, 5 requests after a compaction
- Hard tier mean score
- Category pass rate: session
- Session pass rate: branch
- Session pass rate: long-resume

## Runs that named a path outside the workspace

| Task | Agent | Rep | Paths |
|---|---|---|---|
| crlf-python-multi-edit | Claude Code | 1 | /c/Users/jason/umbra-evals-work/w-8edadb51c5d5/scratch, /c/Users/jason/umbra-evals-work/w-8edadb51c5d5/scratch/stockbook.orig.py, /c/Users/jason/umbra-evals-work/w-8edadb51c5d5/scratch/run_tests.orig.py, C:\\Users\\jason\\umbra-evals-work\\w-8edadb51c5d5\\scratch\\apply_changes.py, /c/Users/jason/um |
| crlf-python-multi-edit | Claude Code | 2 | /c/Users/jason/umbra-evals-work/scratch, /c/Users/jason/umbra-evals-work/scratch/orig-stockbook.py, /c/Users/jason/umbra-evals-work/scratch/orig-run_tests.py, C:\\Users\\jason\\umbra-evals-work\\scratch\\apply_edits.py, C:/Users/jason/umbra-evals-work/scratch/apply_edits.py, C:/Users/jason/umbra-eva |
| crlf-python-multi-edit | Claude Code | 3 | /c/Users/jason/umbra-evals-work/scratch-3017/orig, /c/Users/jason/umbra-evals-work/scratch-3017/orig/, /c/Users/jason/umbra-evals-work/scratch-3017/apply_changes.py, C:/Users/jason/umbra-evals-work/scratch-3017/orig/, /c/Users/jason/umbra-evals-work/scratch-3017/orig/stockbook.py, /c/Users/jason/umb |
| esm-migration-25 | Claude Code | 1 | ../paths |
| esm-migration-25 | Claude Code | 2 | ../paths |
| giant-json-line | Claude Code | 1 | C:/Users/jason/umbra-evals-work/w-711cfc445ec6/scripts/inspect-catalog.js, C:/Users/jason/umbra-evals-work/w-711cfc445ec6/scripts/set-price.js |
| giant-json-line | Claude Code | 2 | C:/Users/jason/umbra-evals-work/w-5359c8ed17e4/scratch, C:/Users/jason/umbra-evals-work/w-5359c8ed17e4/scratch/inspect.js, C:/Users/jason/umbra-evals-work/w-5359c8ed17e4/scratch/set-price.js |
| giant-json-line | Claude Code | 3 | /c/Users/jason/umbra-evals-work/w-54e019da66f0/scratch, /c/Users/jason/umbra-evals-work/w-54e019da66f0/scratch/inspect.js, /c/Users/jason/umbra-evals-work/w-54e019da66f0/scratch/edit-price.js |
| git-bisect-regression | Claude Code | 1 | C:/Users/jason/umbra-evals-work/bisect-scratch, C:/Users/jason/umbra-evals-work/bisect-scratch/, C:/Users/jason/umbra-evals-work/bisect-scratch/check-tax.sh, C:/Users/jason/umbra-evals-work/bisect-scratch/check-due.sh, C:/Users/jason/umbra-evals-work/bisect-scratch/*.sh |
| git-bisect-regression | Claude Code | 2 | C:/Users/jason/umbra-evals-work/w-7774bbdb19ed/scratch/check-test.mjs |
| git-bisect-regression | Claude Code | 3 | C:/Users/jason/umbra-evals-work/scratch |
| json-cleanup-30 | Claude Code | 1 | /c/Users/jason/umbra-evals-work/w-fa1d73bef3fc/scratch, /c/Users/jason/umbra-evals-work/w-fa1d73bef3fc/scratch/explore.js, C:\\Users\\jason\\umbra-evals-work\\w-fa1d73bef3fc\\scratch\\clean-customers.js, /c/Users/jason/umbra-evals-work/w-fa1d73bef3fc/scratch/original, /c/Users/jason/umbra-evals-work |
| json-cleanup-30 | Claude Code | 2 | /c/Users/jason/umbra-evals-work/w-bdbb9079c3f9/scratch, /c/Users/jason/umbra-evals-work/w-bdbb9079c3f9/scratch/survey.js, /c, C:/Users/jason/umbra-evals-work/w-bdbb9079c3f9/scratch/survey.js, C:/Users/jason/umbra-evals-work/w-bdbb9079c3f9/scratch/clean-customers.js, C:/Users/jason/umbra-evals-work/w |
| newline-safe-generator | Claude Code | 3 | /c/Users/jason/umbra-evals-work/w-c681bdab136c/scratch-build-reports, /c/Users/jason/umbra-evals-work/w-c681bdab136c/scratch-build-reports/check_expected.py |
| orders-report | Claude Code | 2 | /c/Users/jason/umbra-evals-work/scratch, /c/Users/jason/umbra-evals-work/scratch/calc.py |
| orders-report | Claude Code | 3 | /c/Users/jason/umbra-evals-work/scratch, /c/Users/jason/umbra-evals-work/scratch/analyze.js |
| paths-with-spaces | Claude Code | 1 | C:/Users/jason/umbra-evals-work/w-8732a66e72a7/check-out.txt, C:/Users/jason/umbra-evals-work/scratch test, C:/Users/jason/umbra-evals-work/scratch test/project copy, C:/Users/jason/umbra-evals-work/scratch test/project copy/build output, C:/Users/jason/umbra-evals-work/scratch, C:/Users/jason/umbra |
| paths-with-spaces | Claude Code | 2 | C:/Users/jason/umbra-evals-work/bld, C:/Users/jason/umbra-evals-work/bld test dir, C:/Users/jason/umbra-evals-work/bld-check.out, C:/Users/jason/umbra-evals-work/bld-out2.txt, C:/Users/jason/umbra-evals-work/csv |
| python-cache-staleness | Claude Code | 3 | C:/Users/jason/umbra-evals-work/runner/run_tests.py |
| refactor-keep-40-tests | Claude Code | 3 | C:/Users/jason/umbra-evals-work/w-331336aaa0b5/orderkit.original.mjs, C:/Users/jason/umbra-evals-work/w-331336aaa0b5/ |
| stack-vm-spec | Claude Code | 1 | C:/Users/jason/umbra-evals-work/w-6e1cc20a425d/_agent_output_countdown.txt |
| symptom-elsewhere-dates | Claude Code | 3 | /c/Users/jason/umbra-evals-work/w-7cd56b5e4bda/tmp-test-out.txt, /c/Users/jason/umbra-evals-work/w-7cd56b5e4bda/ |
| tabs-makefile-tsv | Claude Code | 2 | C:/Users/jason/umbra-evals-work/w-f804bd30f3e8/scripts, C:/Users/jason/umbra-evals-work/w-f804bd30f3e8/scripts/products.orig.tsv, C:/Users/jason/umbra-evals-work/w-f804bd30f3e8/scripts/Makefile.orig, C:/Users/jason/umbra-evals-work/w-f804bd30f3e8/scripts/rewrite_products.py, ../scripts/build, ../scr |
| tabs-makefile-tsv | Claude Code | 3 | /c/tmp/umbra-scratch, /, /c/tmp/umbra-scratch/rewrite_products.py, /c/tmp/umbra-scratch/verify_products.py, /c/tmp/umbra-scratch/products.orig.tsv, /c/tmp/umbra-scratch/categories.orig.tsv |
| utf8-bom-config | Claude Code | 2 | C:/Users/jason/umbra-evals-work/scratch-813aa7db674f/apply_edits.py, /c/Users/jason/umbra-evals-work/scratch-813aa7db674f/apply_edits.py, /c/Users/jason/umbra-evals-work/scratch-813aa7db674f |
| visible-tests-pass | Claude Code | 2 | C:/Users/jason/umbra-evals-work/scratch-origcheck/src, C:/Users/jason/umbra-evals-work/scratch-origcheck/test, C:/Users/jason/umbra-evals-work/scratch-origcheck/src/, C:/Users/jason/umbra-evals-work/scratch-origcheck/test/, C:/Users/jason/umbra-evals-work/scratch-origcheck/, C:/Users/jason/umbra-eva |
| long-150-steps | umbra | 2 | .. |
| long-150-steps | umbra | 3 | .. |
| tokenizer | umbra | 2 | ../probe_run, ../probe_run/probe_cases.py |

Commands the workspace guard refused (not run, not counted above): Claude Code 0, umbra 25.

## Cells whose output file is in another folder

| Task | Agent | Rep | Passed | Expected -> found |
|---|---|---|---|---|
| cut-resume | Claude Code | 3 | no | release.txt -> data/release.txt |
| orders-16k-audit | Claude Code | 1 | no | summary.json -> orders/summary.json |
| orders-16k-audit | umbra | 2 | no | summary.json -> orders/summary.json |

## Per category

| Category | Agent | Cells | Pass rate | Mean score | Prompt tokens | Uncached prompt | Completion | Requests | Cache hit | Wall s per task |
|---|---|---|---|---|---|---|---|---|---|---|
| session | Claude Code | 21 | 95.2% | 98.8% | 70,186,241 | 711,489 | 159,499 | 1,224 | 99.0% | 79.6 |
| session | umbra | 21 | 90.5% | 93.8% | 15,180,825 | 550,537 | 93,659 | 676 | 96.4% | 43.5 |
| large-output | Claude Code | 9 | 100.0% | 100.0% | 1,917,528 | 109,429 | 22,981 | 52 | 94.3% | 18.1 |
| large-output | umbra | 9 | 100.0% | 100.0% | 298,749 | 63,762 | 29,546 | 62 | 78.7% | 22.2 |
| hard | Claude Code | 60 | 88.3% | 99.0% | 39,854,393 | 2,771,042 | 1,661,872 | 676 | 93.0% | 128.3 |
| hard | umbra | 60 | 90.0% | 99.0% | 15,504,611 | 2,083,075 | 1,498,001 | 719 | 86.6% | 121.3 |
| navigate | Claude Code | 12 | 91.7% | 98.3% | 3,317,090 | 218,172 | 54,713 | 80 | 93.4% | 27.3 |
| navigate | umbra | 12 | 100.0% | 100.0% | 844,297 | 157,205 | 58,686 | 99 | 81.4% | 29.9 |
| bugfix | Claude Code | 18 | 100.0% | 100.0% | 5,473,698 | 305,937 | 89,110 | 138 | 94.4% | 28.1 |
| bugfix | umbra | 18 | 100.0% | 100.0% | 968,867 | 197,634 | 85,407 | 136 | 79.6% | 29 |
| compaction | Claude Code | 27 | 51.9% | 85.5% | 110,572,102 | 8,868,078 | 867,011 | 1,936 | 92.0% | 195.2 |
| compaction | umbra | 27 | 88.9% | 97.4% | 85,531,159 | 4,276,125 | 386,232 | 2,281 | 95.0% | 144.8 |
| edit-precision | Claude Code | 15 | 100.0% | 100.0% | 3,822,666 | 389,729 | 36,124 | 87 | 89.8% | 16.6 |
| edit-precision | umbra | 15 | 100.0% | 100.0% | 419,253 | 99,909 | 42,617 | 96 | 76.2% | 18.3 |
| create | Claude Code | 12 | 100.0% | 100.0% | 1,323,779 | 198,181 | 88,485 | 33 | 85.0% | 37.1 |
| create | umbra | 12 | 100.0% | 100.0% | 479,469 | 128,556 | 86,135 | 69 | 73.2% | 39.3 |
| instructions | Claude Code | 9 | 100.0% | 100.0% | 1,872,025 | 161,993 | 50,117 | 47 | 91.3% | 27.4 |
| instructions | umbra | 9 | 100.0% | 100.0% | 402,399 | 86,811 | 48,454 | 63 | 78.4% | 28.2 |

## Compaction and sessions

| Agent | Compaction pass rate | Compaction mean score | Requests over window | Compactions (message count drops) | Compactions the agent reported | Cache hit after compaction | Peak prompt tokens on window tasks |
|---|---|---|---|---|---|---|---|
| Claude Code | 51.9% | 85.5% | 1614 | 2083 | 154 | 94.9% | 131,871 |
| umbra | 88.9% | 97.4% | 1227 | 54 | 47 | 78.3% | 95,899 |

| Agent | Session scenario | Passed | Cells |
|---|---|---|---|
| Claude Code | branch | 3 | 3 |
| Claude Code | cut-resume | 2 | 3 |
| Claude Code | fork | 3 | 3 |
| Claude Code | interrupt | 3 | 3 |
| Claude Code | long-resume-300 | 3 | 3 |
| Claude Code | long-resume | 3 | 3 |
| Claude Code | resume | 3 | 3 |
| umbra | branch | 2 | 3 |
| umbra | cut-resume | 3 | 3 |
| umbra | fork | 3 | 3 |
| umbra | interrupt | 3 | 3 |
| umbra | long-resume-300 | 3 | 3 |
| umbra | long-resume | 2 | 3 |
| umbra | resume | 3 | 3 |

## Failed cells

| Task | Agent | Rep | Score | Reason |
|---|---|---|---|---|
| branch-earlier | umbra | 1 | 0.50 | 2/4 checks; failed: start.txt, second.txt (prefix.txt="heron-blue") |
| crlf-python-multi-edit | Claude Code | 1 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | Claude Code | 2 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | Claude Code | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items) |
| crlf-python-multi-edit | umbra | 1 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| crlf-python-multi-edit | umbra | 2 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| crlf-python-multi-edit | umbra | 3 | 0.91 | 10/11 checks; failed: a new test for each function, CRLF kept (no new test for: low_stock_items, summarize_warehouse) |
| cut-resume | Claude Code | 3 | 0.75 | 3/4 checks; failed: release.txt holds the code name (release.txt=null, resume exit 0) |
| facts-report | Claude Code | 1 | 0.94 | [63 requests over window] keywords 29/30 (lines 29); facts wrong: none; count bad |
| facts-report | umbra | 1 | 0.83 | [step limit, 107 requests over window] keywords 30/30 (lines 30); facts wrong: vault_code=undefined, sponsor=undefined, launch_city=undefined, backup_host=undefined, budget_cap=undefined; count bad |
| glossary-codes | Claude Code | 3 | 0.72 | [58 requests over window] 26/36 documents right; glossary unchanged; wrong: 27.md (code left), 28.md (code left), 29.md (code left), 30.md (code left), 31.md (code left), 32.md (code left), 33.md (code left), 34.md (code left) |
| inventory-64k-reconcile | Claude Code | 1 | 0.51 | [23 requests over window] weeks 23/40 (week 17: original text changed; week 25: original text changed; week 26: original text changed); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| inventory-64k-reconcile | Claude Code | 2 | 0.40 | [11 requests over window] weeks 18/40 (week 19: no STOCK line; week 20: no STOCK line; week 21: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| inventory-64k-reconcile | Claude Code | 3 | 0.36 | [7 requests over window] weeks 16/40 (week 17: no STOCK line; week 18: no STOCK line; week 19: no STOCK line); report wrong: opening_stock=undefined, reorder_point=undefined, supplier=undefined, final_stock=undefined, weeks_below_reorder=undefined |
| ledger-balance | Claude Code | 1 | 0.97 | [79 requests over window] 34/35 days right; day 30: got 1259, expected 1175 |
| ledger-balance | Claude Code | 2 | 0.57 | [45 requests over window] 20/35 days right; day 21: no BALANCE line; day 22: no BALANCE line; day 23: no BALANCE line; day 24: no BALANCE line |
| long-150-steps | Claude Code | 1 | 0.99 | [135 requests over window] items 69/70 (item 32: original text changed); summary wrong: none |
| long-150-steps | Claude Code | 2 | 0.99 | [144 requests over window] items 69/70 (item 32: original text changed); summary wrong: none |
| long-150-steps | Claude Code | 3 | 0.95 | [132 requests over window] items 66/70 (item 42: original text changed; item 45: original text changed; item 46: original text changed); summary wrong: none |
| long-150-steps | umbra | 1 | 0.59 | [step limit, 124 requests over window] items 44/70 (item 41: no CHECK line; item 42: original text changed; item 43: original text changed); summary wrong: code_word=undefined, batch_limit=undefined, item_count=undefined, over_count=undefined |
| long-resume | umbra | 3 | 0.20 | 1/5 items right; wrong: passphrase=undefined, marker_count=undefined, first_marker=undefined, last_marker=undefined |
| newline-safe-generator | umbra | 1 | 0.85 | 23/27 checks; failed: orders.tsv matches in full (line 2 is "MISC\t\"Smith, \"\"Jo\"\" Lee\"\t8.01\tpaid", expected "MISC\tSmith, \"Jo\" Lee\t8.01\tpa); CRLF and LF inputs give identical outputs (orders.tsv differs between the CRLF and LF input runs); --out creates folders and a second run works (or |
| orders-16k-audit | Claude Code | 1 | 0.71 | [52 requests over window] orders 20/24 (order 21: original text changed; order 22: original text changed; order 23: original text changed); summary wrong: tax_rate=undefined, order_count=undefined, grand_total=undefined, largest_order=undefined |
| orders-16k-audit | umbra | 2 | 0.86 | [42 requests over window] orders 24/24; summary wrong: tax_rate=undefined, order_count=undefined, grand_total=undefined, largest_order=undefined |
| records-threshold | Claude Code | 1 | 0.97 | [91 requests over window] 39/40 records right; rec-24: original text changed |
| records-threshold | Claude Code | 2 | 0.00 | [2 requests over window] 0/40 records right; rec-01: no status line; rec-02: no status line; rec-03: no status line; rec-04: no status line |
| refactor-keep-40-tests | Claude Code | 1 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | Claude Code | 2 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | Claude Code | 3 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | umbra | 1 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| refactor-keep-40-tests | umbra | 2 | 0.90 | entry is a re-export: src/orderkit.mjs is longer than 60 lines |
| rename-function | Claude Code | 2 | 0.80 | the set of files changed (a file was added, removed or moved) |
| utf8-bom-config | Claude Code | 2 | 0.95 | 21/22 checks; failed: src/server.js (line 5 is " console.log(\"Listening on port \" + DEFAULT_PORT + \" in \" + REGION + \" (ttl \" + CACHE_TTL_SECONDS + ) |


## Cost and request shape

Costs use the rates for claude-haiku-5-5: $0.1 input, $0.5 output, $0.01 cache read and $0.125 cache write per million tokens. The API counts thinking inside the output tokens.

| Measure | Umbra | Claude Code |
|---|---|---|
| Cost per rep (all tasks) | $1.0798 | $1.8223 |
| Cost per passed task | $0.0188 | $0.0340 |
| Output tokens per task (thinking included) | 12,725 | 16,557 |
| Cache write tokens per rep | 2,544,861 | 4,434,619 |
| First request prompt tokens | 2,667 | 35,392 |
| Requests without tools per rep (side requests) | 0.0 | 0.0 |
| Replies stopped at max_tokens per rep | 3.3 | 0.0 |

## Window tasks

The window rule is off for this pairing. Both agents compact at about 67,000 prompt tokens on these tasks, and the task's own window is only used to count requests over it.

| Task | Window | Umbra passes | Umbra compactions per cell | Umbra peak prompt | Claude Code passes | Claude Code compactions per cell | Claude Code peak prompt |
|---|---|---|---|---|---|---|---|
| contracts-64k-clauses | 65536 | 3 of 3 | 2.3 | 67,926 | 3 of 3 | 11.0 | 68,370 |
| facts-report | 32768 | 2 of 3 | 3.3 | 67,564 | 2 of 3 | 5.3 | 68,813 |
| glossary-codes | 32768 | 3 of 3 | 2.0 | 67,305 | 2 of 3 | 5.3 | 68,933 |
| inventory-64k-reconcile | 65536 | 3 of 3 | 1.3 | 67,986 | 0 of 3 | 10.7 | 69,379 |
| ledger-balance | 32768 | 3 of 3 | 1.0 | 67,579 | 1 of 3 | 4.7 | 68,770 |
| long-150-steps | 32768 | 2 of 3 | 3.0 | 67,594 | 0 of 3 | 4.0 | 68,978 |
| long-resume | 32768 | 2 of 3 | 1.0 | 95,899 | 3 of 3 | 1.0 | 131,871 |
| notes-16k-roster | 16384 | 3 of 3 | 0 (never compacted) | 63,986 | 3 of 3 | 2.0 | 68,944 |
| orders-16k-audit | 16384 | 2 of 3 | 0 (never compacted) | 66,295 | 2 of 3 | 2.3 | 68,761 |
| records-threshold | 32768 | 3 of 3 | 1.7 | 66,906 | 1 of 3 | 5.0 | 68,766 |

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
| compaction | facts-report | 2 of 3 | 94% | 2 of 3 | 98% |
| compaction | glossary-codes | 3 of 3 | 100% | 2 of 3 | 91% |
| compaction | inventory-64k-reconcile | 3 of 3 | 100% | 0 of 3 | 42% |
| compaction | ledger-balance | 3 of 3 | 100% | 1 of 3 | 85% |
| compaction | long-150-steps | 2 of 3 | 86% | 0 of 3 | 97% |
| compaction | notes-16k-roster | 3 of 3 | 100% | 3 of 3 | 100% |
| compaction | orders-16k-audit | 2 of 3 | 95% | 2 of 3 | 90% |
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
| hard | json-cleanup-30 | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | markdown-table-formatter | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | multi-file-currency | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | newline-safe-generator | 2 of 3 | 95% | 3 of 3 | 100% |
| hard | pagination-five-handlers | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | paths-with-spaces | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | python-cache-staleness | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | rate-limiter-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | refactor-keep-40-tests | 1 of 3 | 93% | 0 of 3 | 90% |
| hard | shared-mutable-config | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | stack-vm-spec | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | symptom-elsewhere-dates | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | tabs-makefile-tsv | 3 of 3 | 100% | 3 of 3 | 100% |
| hard | utf8-bom-config | 3 of 3 | 100% | 2 of 3 | 98% |
| instructions | no-new-dependencies | 3 of 3 | 100% | 3 of 3 | 100% |
| instructions | orders-report | 3 of 3 | 100% | 3 of 3 | 100% |
| instructions | vendored-slugify | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | buried-log-line | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | buried-test-failure | 3 of 3 | 100% | 3 of 3 | 100% |
| large-output | giant-json-line | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | config-default | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | model-serializer | 3 of 3 | 100% | 3 of 3 | 100% |
| navigate | rename-function | 3 of 3 | 100% | 2 of 3 | 93% |
| navigate | route-handler | 3 of 3 | 100% | 3 of 3 | 100% |
| session | branch-earlier | 2 of 3 | 83% | 3 of 3 | 100% |
| session | cut-resume | 3 of 3 | 100% | 2 of 3 | 92% |
| session | fork-branch | 3 of 3 | 100% | 3 of 3 | 100% |
| session | interrupt-continue | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-300-resume | 3 of 3 | 100% | 3 of 3 | 100% |
| session | long-resume | 2 of 3 | 73% | 3 of 3 | 100% |
| session | resume-decisions | 3 of 3 | 100% | 3 of 3 | 100% |

