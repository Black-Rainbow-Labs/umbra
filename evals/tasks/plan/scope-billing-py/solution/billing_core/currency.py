"""The currency part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .state import _RATES, _audit
from .money_core import MoneyError, money, to_decimal


_MONEY_RE = re.compile(r"^\s*(?:(?P<code1>[A-Z]{3})\s+)?(?P<sign>-)?(?P<symbol>[$])?(?P<num>[0-9][0-9,]*(?:\.[0-9]+)?)(?:\s+(?P<code2>[A-Z]{3}))?\s*$")


def parse_money(text, default_currency="USD"):
    """Parses text such as `USD 12.50`, `$1,200.00` or `12.50 EUR` into Money."""
    match = _MONEY_RE.match(text)
    if not match:
        raise MoneyError("cannot parse money: %r" % (text,))
    code = match.group("code1") or match.group("code2")
    if code and match.group("symbol"):
        raise MoneyError("currency given twice: %r" % (text,))
    currency = code or default_currency
    amount = Decimal(match.group("num").replace(",", ""))
    if match.group("sign"):
        amount = -amount
    return money(amount, currency)


def set_rate(source, target, rate):
    """Sets the exchange rate from source to target, and the inverse rate."""
    value = to_decimal(rate)
    if value <= 0:
        raise MoneyError("rate must be positive")
    _RATES[(source, target)] = value
    _RATES[(target, source)] = (Decimal(1) / value).quantize(Decimal("0.00000001"))
    _audit("rate_set", source=source, target=target, rate=str(value))


def get_rate(source, target):
    """Returns the rate from source to target, going through USD when there is no direct rate."""
    if source == target:
        return Decimal(1)
    if (source, target) in _RATES:
        return _RATES[(source, target)]
    if (source, "USD") in _RATES and ("USD", target) in _RATES:
        return _RATES[(source, "USD")] * _RATES[("USD", target)]
    if ("USD", source) in _RATES and ("USD", target) in _RATES:
        return _RATES[("USD", target)] / _RATES[("USD", source)]
    raise MoneyError("no rate from %s to %s" % (source, target))


def convert_money(m, target):
    """Converts an amount to another currency and records the conversion in the audit log."""
    rate = get_rate(m.currency, target)
    result = money(m.amount * rate, target)
    _audit("convert", source=m.currency, target=target, amount=str(m.amount), result=str(result.amount))
    return result
