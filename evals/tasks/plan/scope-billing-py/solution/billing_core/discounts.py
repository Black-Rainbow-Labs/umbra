"""The discounts part of billing."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re
from .state import _COUPONS, _COUPON_USES, _audit
from .money_core import add_money, compare_money, money, scale_money, to_decimal, zero
from .lines import subtotal_of


@dataclass
class Coupon:
    """A discount code with its kind, value and limits."""
    code: str
    kind: str
    value: Decimal
    min_subtotal: Decimal = Decimal(0)
    expires: date = None
    max_uses: int = 0
    stackable: bool = False


COUPON_KINDS = ("percent", "fixed", "free_shipping")


VOLUME_TIERS = [(100, Decimal("0.15")), (50, Decimal("0.10")), (10, Decimal("0.05"))]


def register_coupon(coupon):
    """Adds a coupon to the registry after checking its kind and value."""
    if coupon.kind not in COUPON_KINDS:
        raise ValueError("unknown coupon kind: " + coupon.kind)
    if coupon.kind == "percent" and not (0 < coupon.value <= 100):
        raise ValueError("percent coupon needs a value between 0 and 100")
    _COUPONS[coupon.code.upper()] = coupon
    _audit("coupon_registered", code=coupon.code.upper(), kind=coupon.kind)
    return coupon


def get_coupon(code):
    """Looks a coupon up by code, ignoring case."""
    coupon = _COUPONS.get(code.upper())
    if coupon is None:
        raise KeyError("unknown coupon: " + code)
    return coupon


def coupon_uses(code):
    """Returns how many times a coupon has been redeemed."""
    return _COUPON_USES.get(code.upper(), 0)


def coupon_problem(coupon, subtotal, today):
    """Returns the reason a coupon cannot be used now, or None when it can."""
    if coupon.expires is not None and today > coupon.expires:
        return "expired"
    if subtotal.amount < coupon.min_subtotal:
        return "subtotal below minimum"
    if coupon.max_uses and coupon_uses(coupon.code) >= coupon.max_uses:
        return "no uses left"
    return None


def discount_amount(coupon, lines, today=None):
    """Returns the discount a coupon gives on a list of lines, or zero when it does not apply."""
    base = subtotal_of(lines)
    if coupon_problem(coupon, base, today or date.today()):
        return zero(base.currency)
    if coupon.kind == "percent":
        return scale_money(base, coupon.value / 100)
    if coupon.kind == "fixed":
        value = money(coupon.value, base.currency)
        return value if compare_money(value, base) <= 0 else base
    return zero(base.currency)


def volume_discount(quantity):
    """Returns the volume discount rate for a quantity, such as 0.10 for 50 or more units."""
    for threshold, rate in VOLUME_TIERS:
        if quantity >= threshold:
            return rate
    return Decimal(0)


def bundle_discount(lines, skus, percent):
    """Gives a percentage off the lines whose sku is in the bundle, when all bundle skus are present."""
    present = set(line.sku for line in lines)
    if not set(skus) <= present:
        return zero(subtotal_of(lines).currency)
    chosen = [line for line in lines if line.sku in skus]
    return scale_money(subtotal_of(chosen), to_decimal(percent) / 100)


def apply_coupons(lines, codes, today=None):
    """Totals the discount of several coupons; only stackable coupons may be combined."""
    today = today or date.today()
    base = subtotal_of(lines)
    total = zero(base.currency)
    used = []
    for code in codes:
        coupon = get_coupon(code)
        if used and not (coupon.stackable and all(get_coupon(u).stackable for u in used)):
            continue
        amount = discount_amount(coupon, lines, today)
        if amount.amount > 0:
            total = add_money(total, amount)
            used.append(coupon.code)
    if base.amount >= 0 and compare_money(total, base) > 0:
        total = base
    return total, used


def redeem_coupons(codes):
    """Counts one use for every coupon code and records it in the audit log."""
    for code in codes:
        key = code.upper()
        _COUPON_USES[key] = _COUPON_USES.get(key, 0) + 1
        _audit("coupon_redeemed", code=key, uses=_COUPON_USES[key])
