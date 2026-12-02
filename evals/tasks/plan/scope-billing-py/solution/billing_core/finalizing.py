"""The finalizing part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .state import _audit
from .discounts import apply_coupons, redeem_coupons
from .totals import invoice_totals
from .validation import validate_invoice


def finalize_invoice(invoice, today=None):
    """Locks a draft invoice, redeems its coupons and records the total in the audit log."""
    problems = validate_invoice(invoice)
    if problems:
        raise ValueError("invoice is not valid: " + "; ".join(problems))
    totals = invoice_totals(invoice, today)
    redeem_coupons(_applied_codes(invoice, today))
    invoice.status = "final"
    _audit("invoice_finalized", number=invoice.number, total=str(totals["total"].amount))
    return totals


def _applied_codes(invoice, today):
    _discount, used = apply_coupons(invoice.lines, invoice.coupons, today)
    return used


def mark_paid(invoice):
    """Marks a final invoice as paid."""
    if invoice.status != "final":
        raise ValueError("only a final invoice can be paid")
    invoice.status = "paid"
    _audit("invoice_paid", number=invoice.number)


def void_invoice(invoice, reason):
    """Voids a draft or final invoice and keeps the reason in the notes."""
    if invoice.status in ("paid", "void"):
        raise ValueError("a %s invoice cannot be voided" % invoice.status)
    invoice.status = "void"
    invoice.notes = (invoice.notes + "\n" if invoice.notes else "") + "void: " + reason
    _audit("invoice_voided", number=invoice.number, reason=reason)
