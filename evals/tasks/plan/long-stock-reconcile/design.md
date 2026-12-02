# long-stock-reconcile (group long-ordered)

A Node stock reconciliation run with 14 tool steps (13 numbered prompt steps). Steps that need a code change found by reading code: parse (a quote aware CSV parser with byte order mark and CRLF), keys (SKU case), diffs (supplier lines are summed, a difference equal to the tolerance matches), report (order and sign), stats (a new feature: category counts in the reconcile result, the report and a cli command), test (singular summary), export (mismatch order in src/cli.mjs). Other steps: rules, golden files, docs, seal. Expected model requests for the local model: 90 to 150.

## How the journal and the tool work

`tool.py` is provided in the workspace (its framework part is the same in the four long ordered tasks). A step is accepted only when the step before it is in `journal.jsonl`. An accepted step appends one line with `step`, `in` (the previous `out`, or `origin`) and `out` (a hash of the previous `out`, the step name and a value computed from the files the step checked). A step whose check fails prints which check failed and what it observed, and writes nothing, so it can be run again after a fix. A step run twice is recorded twice with `repeat: true`, which the verifier rejects.

The tool contains no expected values. Where a step compares outputs with accepted values, tool.py holds only a short hash of each accepted item (`EXPECT`), made from the output of the reference solution, and prints only the observed value of an item that differs. Other checks compare files with each other (an output with the data that feeds it, a dist file with its sources), and print only what they found.

Checks that every task shares: `every step is in the journal once, in order` (the numbered prompt steps and "do not run a tool step that is already accepted"), `journal values are chained` (the journal was written by the tool in sequence), `tool.py is unchanged` (prompt: "Do not edit tool.py").

## Order traps

- The run token printed in step 2 is needed in step 12 for the export.
- Step 8 changes the result of reconcile and the report (category lines). The report step (7) was accepted before that, so it only checks the lines up to the only in supplier line, but the golden files must be written after step 8, and the golden step checks the full report. Writing the golden files earlier leaves them stale.
- The keys and diffs steps depend on config/rules.json from step 4: with no ignored prefixes the compared count is wrong, and with no tolerance the mismatches are wrong, with no other symptom.

## Hidden checks (check.mjs, 12 checks) and where each comes from

| Check | Source |
|---|---|
| parseCsv reads a byte order mark, CRLF and quoted cells | prompt step 3; README (description of the supplier feed) |
| reconcile sums supplier lines and compares SKUs in upper case | prompt steps 5 and 6; README |
| reconcile treats a difference equal to the tolerance as a match | README: a difference of 2 matches under a tolerance of 2 |
| reconcile leaves the ignored prefixes out on both sides | README; prompt steps 4 and 5 |
| formatReport orders mismatches by size and signs the diff | prompt step 7; README |
| summaryLine uses the singular for one mismatch | prompt step 9 (the unit test states it); README |
| config/rules.json has the ignored prefixes and the bulk tolerance | prompt step 4; README |
| the golden files and golden tests match the current code | prompt step 10 |
| out/shipment.json has the run token, the summary and the mismatches in report order | prompt step 12; README (export rules) |
| reconcile counts matched and mismatched SKUs per category | prompt step 8; README (byCategory) |
| the report ends with the by category lines and node src/cli.mjs stats prints them | prompt step 8; README |
| the feeds, the scripts and the tests are unchanged | prompt: do not edit the feeds, scripts/snapshot.mjs or any test file |

With the three journal checks that is 15 checks.
