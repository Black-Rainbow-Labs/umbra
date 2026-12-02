"""The totals part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import add_money, scale_money, sub_money, zero
from .tax import total_tax
from .discounts import apply_coupons
from .lines import subtotal_of


def invoice_totals(invoice, today=None):
    """Returns subtotal, discount, tax and total of an invoice as a dict of Money."""
    subtotal = subtotal_of(invoice.lines) if invoice.lines else zero(invoice.currency)
    discount, _used = apply_coupons(invoice.lines, invoice.coupons, today) if invoice.lines else (zero(invoice.currency), [])
    tax = total_tax(invoice.lines, invoice.region) if invoice.lines else zero(invoice.currency)
    if subtotal.amount > 0 and discount.amount > 0:
        tax = scale_money(tax, (subtotal.amount - discount.amount) / subtotal.amount)
    total = add_money(sub_money(subtotal, discount), tax)
    return {"subtotal": subtotal, "discount": discount, "tax": tax, "total": total}
