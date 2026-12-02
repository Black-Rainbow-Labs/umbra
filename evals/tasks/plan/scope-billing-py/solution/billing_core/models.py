"""The models part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re


PAYMENT_TERMS = {"due_on_receipt": 0, "net7": 7, "net15": 15, "net30": 30, "net45": 45, "net60": 60}


LATE_FEE_PERCENT = Decimal("1.5")


STATUSES = ("draft", "final", "paid", "void")


@dataclass
class Invoice:
    """An invoice for one customer in one currency."""
    number: str
    customer: str
    currency: str
    region: str
    lines: list = field(default_factory=list)
    coupons: list = field(default_factory=list)
    issued: date = None
    terms: str = "net30"
    status: str = "draft"
    notes: str = ""


def due_date(invoice):
    """Returns the date the invoice falls due."""
    return invoice.issued + timedelta(days=PAYMENT_TERMS[invoice.terms])
