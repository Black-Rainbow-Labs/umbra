"""Money helpers shared by the modules that compute an amount."""

from decimal import Decimal, ROUND_HALF_EVEN, ROUND_HALF_UP

from billing import settings

MODES = {"half_even": ROUND_HALF_EVEN, "half_up": ROUND_HALF_UP}


def round_money(amount):
    """Rounds an amount to two decimal places using the configured rounding mode; returns a float."""
    exact = Decimal(repr(float(amount)))
    return float(exact.quantize(Decimal("0.01"), rounding=MODES[settings.rounding_mode()]))


def sum_money(amounts):
    """Adds amounts and rounds the sum to two decimal places."""
    return round_money(sum(amounts))


def format_money(amount):
    """Formats an amount for printing with the currency symbol, for example $1,234.50."""
    return f"{settings.currency_symbol()}{round_money(amount):,.2f}"
