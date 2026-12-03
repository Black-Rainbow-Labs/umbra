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

## Regions, invoices and carryover

- `data/customers.csv` (header `customer,country,name`) gives each customer's country. It is maintained by hand and
  is not edited when it is untidy. Customer ids are compared in upper case without surrounding spaces, and country
  codes are used in upper case without surrounding spaces. A customer with no row in the file is counted under `ZZ`.
- `stage_regions` writes `out/regions.csv` with the header `country,customers,gross,net`: one row per country with the
  number of customers and the sums of their gross and net totals from `out/totals.json`, two decimals. Money is added
  as Decimal. Rows are sorted by net total as a number, highest first, then by country.
- `stage_invoices` writes `out/invoices.csv` with the header `invoice,customer,net,issued,due,rates`, one row per
  invoiced customer in report order. `invoice` is `INV-<batch id>-<n>`, where n is the position in the file starting at
  1, written with three digits (`INV-b12345-001`). `net` is the net total from `out/totals.json`. `issued` is the latest
  order date of the customer in `out/converted.csv`. `rates` is `rate_table` from `config.json`, or empty when the
  setting is missing.
- `due` is 30 days after `issued`. A due date that is a Saturday or a Sunday, or that is listed in
  `data/holidays.json` (a list of `YYYY-MM-DD` texts), moves forward to the next day that is none of these.
- `min_invoice` in `config.json` (a text with two decimals) is the smallest net total that is invoiced. A customer
  whose net total is less than `min_invoice` is not on `out/invoices.csv` and does not use up an invoice number.
  Without `min_invoice` every customer is invoiced.
- `stage_carryover` writes `out/carryover.json`: a list with one object for each customer that is not invoiced
  because of `min_invoice`, with the keys `customer`, `net` (the net total text) and `from_batch` (the batch id), in
  report order. The list is empty when everybody is invoiced. `python -m pipeline.stages` runs the stages in this
  order: convert, totals, render, regions, invoices, carryover.
- Every customer's net total is invoiced or carried over, never both and never neither.
