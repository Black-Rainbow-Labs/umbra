"""The reports part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import add_money, format_money
from .models import due_date
from .totals import invoice_totals


def render_csv(invoices, today=None):
    """Renders invoices as CSV with one row per invoice."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["number", "customer", "status", "issued", "due", "subtotal", "discount", "tax", "total"])
    for invoice in invoices:
        t = invoice_totals(invoice, today)
        writer.writerow([invoice.number, invoice.customer, invoice.status, invoice.issued.isoformat(), due_date(invoice).isoformat()] + [format_money(t[k], "plain") for k in ("subtotal", "discount", "tax", "total")])
    return buffer.getvalue()


def render_summary(invoices, today=None):
    """Renders one line per invoice and a grand total in the currency of the first invoice."""
    rows = []
    grand = None
    for invoice in invoices:
        total = invoice_totals(invoice, today)["total"]
        grand = total if grand is None else add_money(grand, total)
        rows.append("%s  %-20s %-6s %s" % (invoice.number, invoice.customer[:20], invoice.status, format_money(total)))
    rows.append("Total: " + (format_money(grand) if grand is not None else "0"))
    return "\n".join(rows)
