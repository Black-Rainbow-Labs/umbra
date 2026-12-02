"""The drafting part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .state import _audit, next_number
from .money_core import Money, money, negate_money, to_decimal
from .models import Invoice, PAYMENT_TERMS
from .lines import LineItem


def create_invoice(customer, currency, region, terms="net30", issued=None):
    """Creates a draft invoice with the next invoice number and records it in the audit log."""
    if terms not in PAYMENT_TERMS:
        raise ValueError("unknown payment terms: " + terms)
    invoice = Invoice(next_number("invoice"), customer, currency, region, issued=issued or date.today(), terms=terms)
    _audit("invoice_created", number=invoice.number, customer=customer)
    return invoice


def add_line(invoice, sku, description, quantity, unit_price, tax_category="standard", discount_percent=0):
    """Adds a line to a draft invoice and returns the line."""
    if invoice.status != "draft":
        raise ValueError("only a draft invoice can change")
    if quantity < 1:
        raise ValueError("quantity must be at least 1")
    price = unit_price if isinstance(unit_price, Money) else money(unit_price, invoice.currency)
    line = LineItem(sku, description, quantity, price, tax_category, to_decimal(discount_percent))
    invoice.lines.append(line)
    return line


def remove_line(invoice, sku):
    """Removes every line with the sku from a draft invoice and returns how many were removed."""
    if invoice.status != "draft":
        raise ValueError("only a draft invoice can change")
    before = len(invoice.lines)
    invoice.lines = [line for line in invoice.lines if line.sku != sku]
    return before - len(invoice.lines)


def credit_note(invoice, skus):
    """Creates a draft invoice with negative lines that reverse the given skus of another invoice."""
    note = Invoice(next_number("credit"), invoice.customer, invoice.currency, invoice.region, issued=invoice.issued, terms="due_on_receipt")
    for line in invoice.lines:
        if line.sku in skus:
            negative = LineItem(line.sku, "Credit: " + line.description, line.quantity, negate_money(line.unit_price), line.tax_category, line.discount_percent)
            note.lines.append(negative)
    _audit("credit_created", number=note.number, against=invoice.number)
    return note
