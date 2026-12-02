"""The aging part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .money_core import scale_money, zero
from .models import LATE_FEE_PERCENT, due_date
from .totals import invoice_totals


def late_fee(invoice, today):
    """Returns the late fee, a flat percentage of the total once per started 30 days overdue."""
    days = (today - due_date(invoice)).days
    if invoice.status != "final" or days <= 0:
        return zero(invoice.currency)
    periods = (days + 29) // 30
    total = invoice_totals(invoice, today)["total"]
    return scale_money(total, LATE_FEE_PERCENT / 100 * periods)


def aging_bucket(invoice, today):
    """Returns the aging bucket name for an invoice: current, 1-30, 31-60 or 61+."""
    days = (today - due_date(invoice)).days
    if days <= 0:
        return "current"
    if days <= 30:
        return "1-30"
    if days <= 60:
        return "31-60"
    return "61+"


def aging_report(invoices, today):
    """Groups final invoices by aging bucket and returns bucket to list of invoice numbers."""
    report = {"current": [], "1-30": [], "31-60": [], "61+": []}
    for invoice in invoices:
        if invoice.status == "final":
            report[aging_bucket(invoice, today)].append(invoice.number)
    return report
