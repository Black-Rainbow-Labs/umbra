"""The conversion part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .state import _audit, next_number
from .currency import convert_money
from .lines import LineItem
from .models import Invoice


def convert_invoice(invoice, target):
    """Returns a new draft invoice with every unit price of another invoice converted to a currency."""
    copy = Invoice(next_number("invoice"), invoice.customer, target, invoice.region, issued=invoice.issued, terms=invoice.terms)
    for line in invoice.lines:
        price = convert_money(line.unit_price, target)
        copy.lines.append(LineItem(line.sku, line.description, line.quantity, price, line.tax_category, line.discount_percent))
    _audit("invoice_converted", number=copy.number, source=invoice.number, target=target)
    return copy
