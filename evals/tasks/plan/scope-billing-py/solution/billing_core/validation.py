"""The validation part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import CURRENCIES
from .tax import known_region
from .discounts import get_coupon
from .totals import invoice_totals


MAX_INVOICE_TOTAL = Decimal("100000.00")


def validate_line(line):
    """Returns a list of problems found in one line item."""
    problems = []
    if not line.sku:
        problems.append("line without sku")
    if line.quantity < 1:
        problems.append("%s: quantity below 1" % line.sku)
    if line.unit_price.amount < 0:
        problems.append("%s: negative price" % line.sku)
    if not (0 <= line.discount_percent <= 100):
        problems.append("%s: discount outside 0-100" % line.sku)
    return problems


def validate_invoice(invoice):
    """Returns a list of problems that stop an invoice from being finalized."""
    problems = []
    if not invoice.customer.strip():
        problems.append("missing customer")
    if invoice.currency not in CURRENCIES:
        problems.append("unknown currency " + invoice.currency)
    if not known_region(invoice.region):
        problems.append("unknown region " + invoice.region)
    if not invoice.lines:
        problems.append("no lines")
    for line in invoice.lines:
        problems.extend(validate_line(line))
        if line.unit_price.currency != invoice.currency:
            problems.append("%s: price currency differs from invoice" % line.sku)
    for code in invoice.coupons:
        try:
            get_coupon(code)
        except KeyError:
            problems.append("unknown coupon " + code)
    if not problems and invoice_totals(invoice)["total"].amount > MAX_INVOICE_TOTAL:
        problems.append("total above %s" % MAX_INVOICE_TOTAL)
    return problems
