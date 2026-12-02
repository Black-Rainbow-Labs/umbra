# Settings

The settings file is config/billing.json. The environment variable BILLING_CONFIG names another file.

| Key | Meaning |
|---|---|
| `currency` | `USD` or `EUR`. Chooses the symbol printed before amounts. |
| `rounding` | `half_even` or `half_up`. Chooses how a half cent is rounded. |
| `default_tax_rate` | The tax rate for an order that does not give one. |
