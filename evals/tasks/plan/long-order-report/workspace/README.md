# Order report

Builds the customer order report for one billing batch from `data/orders.csv`.

Stages, in `pipeline/stages.py`: `stage_convert` writes `out/converted.csv`, `stage_totals` writes
`out/totals.json`, `stage_render` writes `out/report.txt`.

## Rules

- `data/orders.csv` is the input of record and is never edited by hand. Fix the loader instead.
- Every amount is converted to the base currency in `config.json` with `data/rates.json`
  (units of each currency per 1 USD). Converted amounts are Decimal values rounded to cents,
  halves rounded up. Floats are never used for money.
- A customer's gross total is the sum of the converted amounts. The discount tier comes from the
  gross total: the highest tier whose `min` is less than or equal to the gross total. `tiers` in
  `config.json` is listed in ascending order of `min`.
- The net total is the gross total less the tier percentage, rounded to cents, halves rounded up.
  Adjustments from `data/adjustments.csv` (header `customer,amount`) are added to the net total
  after the discount. They never change the tier.
- Report rows are sorted by net total, highest first, then by customer id.
- Each accepted batch gets a heading and a `Sealed` line in `CHANGELOG.md`.

`python tool.py <step>` runs the checks for one step of a batch. `journal.jsonl` is written by the tool.

## More rules

- An order that appears more than once with the same customer, date, currency (after the loader has cleaned
  it up) and amount is a resend and counts once. The first one stays.
- `out/totals.json` holds one row per customer with `customer`, `gross`, `pct`, `adjustment` and `net`, all as
  text with two decimals except `pct`. `adjustment` is `0.00` for a customer with no adjustment.
- Report rows are sorted by net total as a number, highest first, then by customer id.
- In the report every money amount has thousands separators and two decimals (`1,395.00`). A customer with an
  adjustment other than 0 has `  adjustment <signed amount>` added at the end of its line, for example
  `  adjustment -139.50`.
- `python -m pipeline.stages` runs the three stages in order and rewrites everything in `out/`. A stage reads
  the files that the stage before it wrote, so run it again after any change to the code or to a data file.
- `snapshots/<batch id>/` holds copies of `out/converted.csv` and `out/totals.json` as they were before any
  adjustment.
