"""The state part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re


_DEFAULT_RATES = {
    ("USD", "EUR"): Decimal("0.92"),
    ("USD", "GBP"): Decimal("0.79"),
    ("USD", "JPY"): Decimal("151.20"),
    ("USD", "CAD"): Decimal("1.36"),
    ("USD", "AUD"): Decimal("1.52"),
    ("USD", "CHF"): Decimal("0.88"),
    ("USD", "SEK"): Decimal("10.45"),
    ("USD", "NOK"): Decimal("10.70"),
    ("USD", "MXN"): Decimal("17.10"),
    ("USD", "INR"): Decimal("83.20"),
}


_AUDIT = []


_RATES = dict(_DEFAULT_RATES)


_COUNTERS = {"invoice": 0, "credit": 0}


_COUPONS = {}


_COUPON_USES = {}


def _audit(event, **details):
    """Appends one entry to the audit log with a running sequence number."""
    entry = {"seq": len(_AUDIT) + 1, "event": event}
    entry.update(details)
    _AUDIT.append(entry)
    return entry


def get_audit_log():
    """Returns a copy of the audit log so callers cannot change it."""
    return [dict(entry) for entry in _AUDIT]


def next_number(kind):
    """Returns the next document number for a kind such as invoice or credit."""
    if kind not in _COUNTERS:
        raise KeyError("unknown number kind: " + kind)
    _COUNTERS[kind] += 1
    prefix = {"invoice": "INV", "credit": "CRN"}[kind]
    return "%s-%05d" % (prefix, _COUNTERS[kind])


def reset_state():
    """Clears the audit log, coupons, coupon uses and number counters, and restores default rates."""
    _AUDIT.clear()
    _RATES.clear()
    _RATES.update(_DEFAULT_RATES)
    _COUNTERS["invoice"] = 0
    _COUNTERS["credit"] = 0
    _COUPONS.clear()
    _COUPON_USES.clear()
