"""The render part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import format_money
from .lines import line_total
from .models import due_date
from .totals import invoice_totals


def describe_invoice(invoice):
    """Returns one line about an invoice: number, customer, status and its first rendered line."""
    first = render_line(invoice.lines[0]).strip() if invoice.lines else "(no lines)"
    return "%s %s [%s] %s" % (invoice.number, invoice.customer, invoice.status, first)


def _pad(text, width, right=False):
    return text.rjust(width) if right else text.ljust(width)


def render_line(line, width=40):
    """Renders one line item as description, quantity, unit price and total."""
    name = line.description[: width - 1] if len(line.description) >= width else line.description
    return "%s %4d %12s %12s" % (_pad(name, width), line.quantity, format_money(line.unit_price), format_money(line_total(line)))


def render_text(invoice, today=None):
    """Renders an invoice as plain text with its totals."""
    totals = invoice_totals(invoice, today)
    out = ["Invoice %s (%s)" % (invoice.number, invoice.status), "Customer: " + invoice.customer, "Issued: %s  Due: %s" % (invoice.issued.isoformat(), due_date(invoice).isoformat()), ""]
    for line in invoice.lines:
        out.append(render_line(line))
    out.append("")
    for key in ("subtotal", "discount", "tax", "total"):
        out.append("%s %s" % (_pad(key.capitalize() + ":", 12), format_money(totals[key], "symbol")))
    if invoice.notes:
        out.extend(["", "Notes: " + invoice.notes])
    return "\n".join(out)
