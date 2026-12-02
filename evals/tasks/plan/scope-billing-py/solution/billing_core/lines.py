"""The lines part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import Money, scale_money, sub_money, sum_money, to_decimal, zero


@dataclass
class LineItem:
    """One invoiced product or service."""
    sku: str
    description: str
    quantity: int
    unit_price: Money
    tax_category: str = "standard"
    discount_percent: Decimal = Decimal(0)


def line_total(line):
    """Returns quantity times unit price less the line's own percentage discount."""
    gross = scale_money(line.unit_price, line.quantity)
    return sub_money(gross, scale_money(gross, to_decimal(line.discount_percent) / 100))


def subtotal_of(lines):
    """Adds up the totals of a list of lines; the currency is the first line's currency."""
    if not lines:
        return zero("USD")
    return sum_money([line_total(line) for line in lines], lines[0].unit_price.currency)
