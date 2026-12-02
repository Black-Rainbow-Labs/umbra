"""The money_core part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re


CURRENCIES = {
    "USD": ("US dollar", 2, "$"),
    "EUR": ("Euro", 2, "EUR "),
    "GBP": ("Pound sterling", 2, "GBP "),
    "JPY": ("Japanese yen", 0, "JPY "),
    "CAD": ("Canadian dollar", 2, "CA$"),
    "AUD": ("Australian dollar", 2, "A$"),
    "CHF": ("Swiss franc", 2, "CHF "),
    "SEK": ("Swedish krona", 2, "SEK "),
    "NOK": ("Norwegian krone", 2, "NOK "),
    "MXN": ("Mexican peso", 2, "MX$"),
    "INR": ("Indian rupee", 2, "INR "),
    "KWD": ("Kuwaiti dinar", 3, "KWD "),
}


class MoneyError(ValueError):
    """Raised for malformed or impossible money values."""


class CurrencyMismatch(MoneyError):
    """Raised when two amounts in different currencies are combined."""


@dataclass(frozen=True)
class Money:
    """An amount of one currency, already rounded to the currency's exponent."""
    amount: Decimal
    currency: str

    def __str__(self):
        return format_money(self, "code")


def currency_exponent(code):
    """Returns how many decimal places the currency uses."""
    if code not in CURRENCIES:
        raise MoneyError("unknown currency: " + code)
    return CURRENCIES[code][1]


def to_decimal(value):
    """Converts an int, float, string or Decimal to Decimal without binary float noise."""
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        return Decimal(repr(value))
    try:
        return Decimal(str(value).strip())
    except InvalidOperation:
        raise MoneyError("not a number: %r" % (value,))


def quantize(amount, currency, rounding=ROUND_HALF_UP):
    """Rounds an amount to the exponent of its currency."""
    step = Decimal(1).scaleb(-currency_exponent(currency))
    return to_decimal(amount).quantize(step, rounding=rounding)


def money(amount, currency="USD"):
    """Builds a Money value, rounding half up to the currency's exponent."""
    return Money(quantize(amount, currency), currency)


def zero(currency="USD"):
    """Returns zero in the given currency."""
    return money(0, currency)


def _same_currency(a, b):
    if a.currency != b.currency:
        raise CurrencyMismatch("%s and %s cannot be combined" % (a.currency, b.currency))


def add_money(a, b):
    """Adds two amounts of the same currency."""
    _same_currency(a, b)
    return Money(a.amount + b.amount, a.currency)


def sub_money(a, b):
    """Subtracts b from a, both in the same currency."""
    _same_currency(a, b)
    return Money(a.amount - b.amount, a.currency)


def scale_money(m, factor, rounding=ROUND_HALF_UP):
    """Multiplies an amount by a factor and rounds back to the currency's exponent."""
    return Money(quantize(m.amount * to_decimal(factor), m.currency, rounding), m.currency)


def negate_money(m):
    """Returns the amount with its sign flipped."""
    return Money(-m.amount, m.currency)


def sum_money(items, currency="USD"):
    """Adds a sequence of amounts; an empty sequence gives zero in the given currency."""
    total = zero(currency)
    for item in items:
        total = add_money(total, item)
    return total


def compare_money(a, b):
    """Returns -1, 0 or 1 comparing two amounts of the same currency."""
    _same_currency(a, b)
    return (a.amount > b.amount) - (a.amount < b.amount)


def format_money(m, style="symbol", thousands=True):
    """Formats an amount as `$1,234.50` (symbol), `USD 1,234.50` (code) or `1234.50` (plain)."""
    exponent = currency_exponent(m.currency)
    body = "{:,.{p}f}".format(abs(m.amount), p=exponent) if thousands else "{:.{p}f}".format(abs(m.amount), p=exponent)
    sign = "-" if m.amount < 0 else ""
    if style == "plain":
        return sign + body
    if style == "code":
        return "%s%s %s" % (sign, m.currency, body)
    if style == "symbol":
        return sign + CURRENCIES[m.currency][2] + body
    raise MoneyError("unknown style: " + style)
