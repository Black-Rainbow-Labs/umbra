"""The tax part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import MoneyError, add_money, scale_money, sub_money, sum_money, to_decimal, zero
from .lines import line_total, subtotal_of


TAX_TABLE = {
    "US-CA": {"standard": Decimal("0.0725"), "reduced": Decimal("0.0"), "digital": Decimal("0.0725")},
    "US-NY": {"standard": Decimal("0.04"), "reduced": Decimal("0.0"), "digital": Decimal("0.04")},
    "US-TX": {"standard": Decimal("0.0625"), "reduced": Decimal("0.0"), "digital": Decimal("0.0625")},
    "US-OR": {"standard": Decimal("0.0"), "reduced": Decimal("0.0"), "digital": Decimal("0.0")},
    "DE": {"standard": Decimal("0.19"), "reduced": Decimal("0.07"), "digital": Decimal("0.19")},
    "FR": {"standard": Decimal("0.20"), "reduced": Decimal("0.055"), "digital": Decimal("0.20")},
    "ES": {"standard": Decimal("0.21"), "reduced": Decimal("0.10"), "digital": Decimal("0.21")},
    "IT": {"standard": Decimal("0.22"), "reduced": Decimal("0.10"), "digital": Decimal("0.22")},
    "NL": {"standard": Decimal("0.21"), "reduced": Decimal("0.09"), "digital": Decimal("0.21")},
    "SE": {"standard": Decimal("0.25"), "reduced": Decimal("0.12"), "digital": Decimal("0.25")},
    "GB": {"standard": Decimal("0.20"), "reduced": Decimal("0.05"), "digital": Decimal("0.20")},
    "CA-ON": {"standard": Decimal("0.13"), "reduced": Decimal("0.05"), "digital": Decimal("0.13")},
    "CA-BC": {"standard": Decimal("0.12"), "reduced": Decimal("0.05"), "digital": Decimal("0.12")},
    "AU": {"standard": Decimal("0.10"), "reduced": Decimal("0.0"), "digital": Decimal("0.10")},
    "JP": {"standard": Decimal("0.10"), "reduced": Decimal("0.08"), "digital": Decimal("0.10")},
    "IN": {"standard": Decimal("0.18"), "reduced": Decimal("0.05"), "digital": Decimal("0.18")},
    "NONE": {"standard": Decimal("0.0"), "reduced": Decimal("0.0"), "digital": Decimal("0.0")},
}


EU_REGIONS = frozenset(["DE", "FR", "ES", "IT", "NL", "SE"])


def known_region(region):
    """Returns True when the region has an entry in the tax table."""
    return region in TAX_TABLE


def tax_rate(region, category="standard"):
    """Returns the tax rate for a region and a line category."""
    if region not in TAX_TABLE:
        raise MoneyError("unknown tax region: " + region)
    rates = TAX_TABLE[region]
    if category not in rates:
        raise MoneyError("unknown tax category: " + category)
    return rates[category]


def tax_on(amount, region, category="standard", inclusive=False):
    """Returns the tax on an amount; with inclusive=True the amount already contains the tax."""
    rate = tax_rate(region, category)
    if inclusive:
        return sub_money(amount, scale_money(amount, Decimal(1) / (1 + rate)))
    return scale_money(amount, rate)


def reverse_charge_applies(seller_region, buyer_region, buyer_is_business):
    """Tells whether the buyer accounts for the tax: a business buying across two EU countries."""
    if not buyer_is_business:
        return False
    return seller_region in EU_REGIONS and buyer_region in EU_REGIONS and seller_region != buyer_region


def tax_breakdown(lines, region):
    """Returns the tax per category for a list of line items, as a dict of category to Money."""
    result = {}
    for line in lines:
        total = line_total(line)
        tax = tax_on(total, region, line.tax_category)
        current = result.get(line.tax_category)
        result[line.tax_category] = tax if current is None else add_money(current, tax)
    return result


def total_tax(lines, region):
    """Returns the tax of all lines in one amount."""
    parts = list(tax_breakdown(lines, region).values())
    if not parts:
        return zero("USD")
    return sum_money(parts, parts[0].currency)


def withholding(amount, percent):
    """Returns the amount withheld at a percentage, such as 15 for 15 percent."""
    return scale_money(amount, to_decimal(percent) / 100)


def effective_rate(lines, region):
    """Returns tax divided by subtotal for the lines, or zero for an empty subtotal."""
    base = subtotal_of(lines)
    if base.amount == 0:
        return Decimal(0)
    return total_tax(lines, region).amount / base.amount
