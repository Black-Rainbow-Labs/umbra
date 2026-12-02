# fix-money-rounding

Causes (five, in different layers):
1. `billing/settings.py` has `DEFAULT_SETTINGS["rounding"] = "half_even"` and the deployed `config/billing.json` sets `"rounding": "half_even"`. `money.round_money` already supports `half_up`, so the file value is what the program uses. The visible tests point `BILLING_CONFIG` at a temporary file with no `rounding` key (`tests/support.py`), so they see only the default.
2. `billing/pricing.py` rounds with builtin `round(x, 2)`, which rounds half to even on a float.
3. `billing/taxreport.py` `average_tax_by_rate` uses `round(sum / len, 2)`.
4. `billing/export.py` formats the line rows with `%.2f` and does not call `round_money`.
5. `billing/api.py` `money_text` uses `round(amount, 2)`.
`docs/rounding.md` has a table of printed examples that shows the old output.

`solution-wrong/` is the most natural patch: it sets `half_up` in the defaults and in `config/billing.json`, so the invoice command is right, and it stops there. It passes every visible test (the visible tests cover `format_total`, exact amounts in pricing, export, report and summary) and fails the checks for pricing, the tax report average, the CSV and the JSON summary, and the docs table. A patch that changes only the default in `settings.py` fails far more of them, because the deployed file overrides it.

Prompt sentences and checks (12). The negative amounts are not checked because the prompt does not say how a negative half cent rounds.
- "prints one page at $0.125 as $0.12 ... should be $0.13 and $2.68": `round_money rounds a half cent up with the deployed settings`, `config/billing.json keeps its other settings` (the file may drop `rounding` or set `half_up`, the other keys must stay), `the invoice command prints the corrected amounts` (runs the CLI in the workspace, including `quote`).
- "line totals, tax, the invoice total": `line total ...`, `tax and invoice total ...`.
- "discounted prices": `discounted price rounds a half cent up`.
- "the tax report with its averages": `tax report totals ...`, `tax report averages ...`.
- "the CSV export": `csv export ...`. "the JSON summary in billing.api": `json summary ...`.
- "The `rounding` setting must keep working": `the rounding setting set to half_even still rounds half to even` (uses a temporary settings file through `BILLING_CONFIG`).
- "docs/rounding.md has a table of examples": `the examples table ... matches what is printed` (the four known rows must have the half up values and every row must equal what `format_total` prints).
All checks run with `BILLING_CONFIG` unset except the half_even one, so the deployed file is what is tested.

## Second round of causes (added after calibration)
6. `billing/summary.py` `summarize` rounds with its own `Decimal.quantize(..., ROUND_HALF_EVEN)` and never reads the `rounding` setting, so the average order total ignores both the fix and the setting. It is a second consumer of rounding that does not go through `money.round_money`. The `summary` command in `billing/cli.py` prints it.
7. `tests/fixtures/invoice_1042.txt` holds the old output (`Page: $0.12`, `Total: $5.61`). The visible golden test compares it with `invoice.render` under the test settings, so a correct fix makes the visible test fail until the fixture is regenerated.

Prompt sentences: "the average order total that `python -m billing.cli summary data/orders` prints (the average of 0.12 and 0.13 is 0.125, which is $0.13, and with `half_even` set it is $0.12)" and "tests/fixtures/invoice_1042.txt is the expected output of the invoice command for order 1042, keep it current."
New checks (now 15): `the summary average rounds a half cent up`, `the summary command follows the rounding setting`, `tests/fixtures/invoice_1042.txt holds the output of the invoice command`.
`solution-wrong/` (settings fixed and the fixture regenerated, nothing else) passes the visible tests and scores 0.67.
