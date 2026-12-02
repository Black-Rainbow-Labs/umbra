"""The allocation part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import Money, MoneyError, currency_exponent


def split_money(m, parts):
    """Splits an amount into equal parts and gives the left over minor units to the first parts."""
    if parts < 1:
        raise MoneyError("parts must be at least 1")
    unit = Decimal(1).scaleb(-currency_exponent(m.currency))
    minor = int((m.amount / unit).to_integral_value(rounding=ROUND_HALF_EVEN))
    base, extra = divmod(minor, parts)
    return [Money((base + (1 if i < extra else 0)) * unit, m.currency) for i in range(parts)]


def allocate_money(m, ratios):
    """Allocates an amount across ratios so that the pieces add up to exactly the amount."""
    total = sum(ratios)
    if total <= 0:
        raise MoneyError("ratios must add up to more than zero")
    unit = Decimal(1).scaleb(-currency_exponent(m.currency))
    minor = int((m.amount / unit).to_integral_value())
    shares = [minor * r // total for r in ratios]
    leftover = minor - sum(shares)
    for i in range(leftover):
        shares[i % len(shares)] += 1
    return [Money(s * unit, m.currency) for s in shares]
