"""Currency conversion of invoice totals."""

from __future__ import annotations

from billing.errors import UnknownCurrencyError
from billing.invoice import Invoice, total_cents

RATES = {"USD": 1.0, "EUR": 0.9, "GBP": 0.8}


def convert_cents(cents: int, currency: str) -> int:
    """Convert an amount in US cents to the currency, rounded to whole cents."""
    if currency not in RATES:
        raise UnknownCurrencyError(f"unknown currency: {currency}")
    return round(cents * RATES[currency])


def total_in(invoice: Invoice, currency: str) -> int:
    """Return the invoice total in the currency."""
    return convert_cents(total_cents(invoice), currency)
