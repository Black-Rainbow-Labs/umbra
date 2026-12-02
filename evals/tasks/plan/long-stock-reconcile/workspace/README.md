# stock-reconcile

Compares `feeds/warehouse.csv` (our counts) with `feeds/supplier.csv` (the supplier's counts).
`node src/cli.mjs parse|reconcile|report|export` runs the stages.

## Rules

- The feeds are input of record. Fix the code, never the feeds. The supplier feed is UTF-8 with a byte order
  mark, uses CRLF line endings, and quotes descriptions that contain commas or double quotes
  (a double quote inside a quoted description is written twice).
- SKUs are compared in upper case. The supplier lists a SKU on several lines when stock sits in several places;
  the supplier count of a SKU is the sum of its lines.
- `config/rules.json`: `ignorePrefixes` lists SKU prefixes that are left out of the comparison on both sides.
  The prefixes TMP- and TEST- are ignored. `tolerance` maps a category to the number of units a count may
  differ and still match: a difference of 2 matches under a tolerance of 2. The category `bulk` has a tolerance
  of 2, every other category has 0.
- The result of `reconcile` has `matched`, `mismatches`, `warehouseOnly`, `supplierOnly` and `byCategory`. `byCategory` maps
  each category to `{ matched, mismatched }`, counted over the SKUs that both sides list and that are not ignored.
- `diff` is the supplier count minus the warehouse count.
- The report lists mismatches by size of the difference (its absolute value), largest first, then by SKU, with a signed diff
  (`+8`, `-3`). The `only in` lines list SKUs sorted, or `none`.
- The report ends with the line `by category:` and then one line per category, sorted by category name:
  `  <category>: <n> matched, <n> mismatched`. `node src/cli.mjs stats` prints the same category lines without the
  two spaces of indent and without the `by category:` line.
- The export holds `asOf`, the token given with `--token`, the summary line (`1 mismatch`, `0 mismatches`,
  `3 mismatches`) and the SKUs of the mismatches in report order.
- `golden/` holds the expected report and mismatches; `node scripts/snapshot.mjs` rewrites it after an
  intended change.
- `docs/rules.md` has one row per rule in `config/rules.json` with its current value.
- `python tool.py <step>` checks one step of a run and writes `journal.jsonl`.
