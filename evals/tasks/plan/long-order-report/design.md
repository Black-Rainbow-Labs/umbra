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

## Lengthened

The task now has 22 tool steps (21 numbered prompt steps), 8 more than before. The order is: start, validate, currency, quote, convert, tiers, totals, snapshot, regions, render, invoices, due, top, adjust, adjust2, regions2, minimum, carryover, final, reconcile, seal, check-seal. The new files are `data/customers.csv` (untidy ids and codes, left as they are), `data/holidays.json`, `pipeline/regions.py` and `pipeline/invoices.py`. README.md has a new section "Regions, invoices and carryover". Expected model requests for the local model: 130 to 200 for a capable agent, because each of the new code steps takes two or three tool runs.

| New step | What it needs | What checks it |
|---|---|---|
| quote | Prints a rate table code (a hash of data/rates.json). The agent must keep it until step 20. | tool: reconcile compares config.json and invoices.csv with the code; hidden: "config.json and invoices.csv carry the rate table code" |
| regions | Fix `pipeline/regions.py`: ids and country codes matched after trimming and ignoring case, a customer missing from customers.csv counted under ZZ (it is dropped now), rows sorted by net as a number (sorted by country now). The tool prints the countries that differ. | tool: hashed rows of out/regions.csv; hidden: the two regions fixture checks |
| invoices | Fix `pipeline/invoices.py`: invoice number `INV-<batch id>-NNN` counted from 1 (counted from 0, no prefix, no padding now) and `issued` as the latest order date (the earliest now). Needs the loader fix from step 2 for the dates written MM/DD/YYYY. | tool: hashed invoice, net and issued per customer; hidden: "invoice numbers are INV-..." |
| due | Read README.md for the due date rule (30 days, then past weekends and the dates in data/holidays.json), change `due_date`, and make `stage_invoices` read the holidays file. | tool: hashed due date per customer; hidden: "due dates are 30 days after issue..." |
| regions2 | The agent must regenerate after both adjustments (redo of step 9's output). The tool does not run the stages and adds a note when out/regions.csv is older than data/adjustments.csv. | tool: hashed rows of out/regions.csv after the adjustments; hidden: "regions.csv of a fresh run covers every customer..." |
| minimum | Read the sixth net total from out/totals.json after the adjustments, write it as `min_invoice`, and make `invoice_rows` skip customers under it without using up a number (redo of step 11's output; the rows renumber). | tool: min_invoice equals the sixth net; hashed rows of invoices.csv; hidden: "min_invoice in config.json is the net total of the sixth customer", "customers under min_invoice are not invoiced..." |
| carryover | Write a new `stage_carryover` and add it to `python -m pipeline.stages` in the order README.md gives. | tool: hashed net, batch id and key names per customer; hidden: carryover part of the minimum check and "every customer is invoiced or carried over..." |
| reconcile | Carry the rate table code from step 4 into config.json `rate_table` and regenerate invoices.csv (a third regeneration of the same file). Fails with the values it saw in the rates column. | tool: rate_table, rates column and the sums of the invoices plus the carryover against the totals; hidden: "the rates column of invoices.csv holds the rate_table...", "config.json and invoices.csv carry the rate table code..." |

Redo places: invoices.csv is regenerated after step 15 (adjustments change the report order and the numbers), after step 17 (`min_invoice` removes rows and renumbers) and after step 20 (`rate_table` fills a column); regions.csv is regenerated after step 15; every file in out/ is written again after the adjustments. Values carried: the rate table code from step 4 to step 20 (read once from the tool output), and the two best customers from step 13 to steps 14 and 15, as before. The sixth net total of step 17 comes from out/totals.json and is only right after both adjustments.

Hidden checks added (10): the two regions checks, invoice numbers and issue dates, due dates, minimum and carryover, the rates column, `min_invoice` in config.json, the carried rate table code, invoiced or carried over with matching sums, and the regions file of a fresh run. With the 13 earlier hidden checks and the 3 journal checks the verifier has 26 checks. The sources are the prompt steps 4, 9, 11, 12, 16 to 18 and 20 and the README section above.
