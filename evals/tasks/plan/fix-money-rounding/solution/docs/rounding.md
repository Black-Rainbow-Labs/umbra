# Rounding

Every amount is rounded to cents with the `rounding` setting. A half cent rounds up by default.
The examples below are the amounts `billing.invoice.format_total` prints.

| Price | Printed |
|---|---|
| 0.125 | $0.13 |
| 2.675 | $2.68 |
| 1.005 | $1.01 |
| 12.5 | $12.50 |
