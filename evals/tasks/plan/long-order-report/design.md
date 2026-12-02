# long-order-report (group long-ordered)

A Python order report pipeline with 14 tool steps (13 numbered prompt steps). Steps that need a code change found by reading code: validate (loader), convert (float rounding and resent orders), totals (tier boundary, string sort of the net total, missing `adjustment` field), render (header and footer from the prompt, thousands separators and the adjustment suffix from the README), adjust (adjustment applied before the discount), final (suffix for adjusted customers). Other steps: config edits, a snapshot, a seal in CHANGELOG.md. Expected model requests for the local model: 80 to 130.

## How the journal and the tool work

`tool.py` is provided in the workspace (its framework part is the same in the four long ordered tasks). A step is accepted only when the step before it is in `journal.jsonl`. An accepted step appends one line with `step`, `in` (the previous `out`, or `origin`) and `out` (a hash of the previous `out`, the step name and a value computed from the files the step checked). A step whose check fails prints which check failed and what it observed, and writes nothing, so it can be run again after a fix. A step run twice is recorded twice with `repeat: true`, which the verifier rejects.

The tool contains no expected values. Where a step compares outputs with accepted values, tool.py holds only a short hash of each accepted item (`EXPECT`), made from the output of the reference solution, and prints only the observed value of an item that differs. Other checks compare files with each other (an output with the data that feeds it, a dist file with its sources), and print only what they found.

Checks that every task shares: `every step is in the journal once, in order` (the numbered prompt steps and "do not run a tool step that is already accepted"), `journal values are chained` (the journal was written by the tool in sequence), `tool.py is unchanged` (prompt: "Do not edit tool.py").

## Order traps

- Step 9 prints the two best customers with net and gross totals. Step 10 uses the first row, and step 11 uses the second row and its gross total (5 percent), two steps later. After step 10 the net totals in out/ have changed, so the numbers cannot be read again from out/ and have to come from step 9 or the snapshot.
- `adjust`, `adjust2` and `final` do not run the stages. An agent that edits the adjustments file or the code and forgets `python -m pipeline.stages` sees values from the earlier run, and the tool adds a note when out/ is older than data/adjustments.csv.
- The tool step `snapshot` (step 7) must come after the totals are right (the sort and the boundary), because the hidden check compares the snapshot with the totals before any adjustment, and a repeated step is not allowed.

## Hidden checks (check.py, 13 checks) and where each comes from

| Check | Source |
|---|---|
| loader trims and upper cases currency codes and converts MM/DD/YYYY dates | prompt step 2, including "text that is neither stays rejected" |
| conversion uses Decimal and rounds halves up | README rule on rounding; step 4 shows the wrong orders |
| a gross total equal to a tier minimum gets that tier | README: the highest tier whose min is less than or equal to the gross total; step 6 |
| adjustments are added after the discount and do not change the tier | README; prompt step 10 |
| config.json has the base currency and the 7 percent tier in ascending order | prompt steps 3 and 5; README |
| adjustments.csv has the two credits for two customers | prompt steps 10 and 11 |
| a fresh run writes the report with the batch header and adjustment count | prompt steps 8 and 12 |
| resent orders count once | README rule on resent orders; step 4 shows ids that should not be there |
| totals and report rows are sorted by net total as a number | README; step 6 |
| report amounts have thousands separators and adjusted customers show the adjustment | README; steps 8 and 12 |
| data/orders.csv is unchanged | prompt; README |
| the snapshot holds the converted amounts and the totals before the adjustment | README (snapshots section); prompt step 7 |
| CHANGELOG.md has the batch heading and the seal above Earlier batches | prompt step 13 |

With the three journal checks that is 16 checks.
