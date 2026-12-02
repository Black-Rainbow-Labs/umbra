"""Billing helpers: money, tax, discounts, invoices and their text renderings."""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP, ROUND_HALF_EVEN, InvalidOperation
import csv
import io
import re

# ----------------------------------------------------------------------------
# Shared state: audit log, exchange rates, number counters, coupon registry
# ----------------------------------------------------------------------------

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


# ----------------------------------------------------------------------------
# Money
# ----------------------------------------------------------------------------

CURRENCIES = {
    "USD": ("US dollar", 2, "$"),
    "EUR": ("Euro", 2, "EUR "),
    "GBP": ("Pound sterling", 2, "GBP "),
    "JPY": ("Japanese yen", 0, "JPY "),
    "CAD": ("Canadian dollar", 2, "CA$"),
    "AUD": ("Australian dollar", 2, "A$"),
    "CHF": ("Swiss franc", 2, "CHF "),
    "SEK": ("Swedish krona", 2, "SEK "),
    "NOK": ("Norwegian krone", 2, "NOK "),
    "MXN": ("Mexican peso", 2, "MX$"),
    "INR": ("Indian rupee", 2, "INR "),
    "KWD": ("Kuwaiti dinar", 3, "KWD "),
}


class MoneyError(ValueError):
    """Raised for malformed or impossible money values."""


class CurrencyMismatch(MoneyError):
    """Raised when two amounts in different currencies are combined."""


@dataclass(frozen=True)
class Money:
    """An amount of one currency, already rounded to the currency's exponent."""
    amount: Decimal
    currency: str

    def __str__(self):
        return format_money(self, "code")


def currency_exponent(code):
    """Returns how many decimal places the currency uses."""
    if code not in CURRENCIES:
        raise MoneyError("unknown currency: " + code)
    return CURRENCIES[code][1]


def to_decimal(value):
    """Converts an int, float, string or Decimal to Decimal without binary float noise."""
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        return Decimal(repr(value))
    try:
        return Decimal(str(value).strip())
    except InvalidOperation:
        raise MoneyError("not a number: %r" % (value,))


def quantize(amount, currency, rounding=ROUND_HALF_UP):
    """Rounds an amount to the exponent of its currency."""
    step = Decimal(1).scaleb(-currency_exponent(currency))
    return to_decimal(amount).quantize(step, rounding=rounding)


def money(amount, currency="USD"):
    """Builds a Money value, rounding half up to the currency's exponent."""
    return Money(quantize(amount, currency), currency)


def zero(currency="USD"):
    """Returns zero in the given currency."""
    return money(0, currency)


def _same_currency(a, b):
    if a.currency != b.currency:
        raise CurrencyMismatch("%s and %s cannot be combined" % (a.currency, b.currency))


def add_money(a, b):
    """Adds two amounts of the same currency."""
    _same_currency(a, b)
    return Money(a.amount + b.amount, a.currency)


def sub_money(a, b):
    """Subtracts b from a, both in the same currency."""
    _same_currency(a, b)
    return Money(a.amount - b.amount, a.currency)


def scale_money(m, factor, rounding=ROUND_HALF_UP):
    """Multiplies an amount by a factor and rounds back to the currency's exponent."""
    return Money(quantize(m.amount * to_decimal(factor), m.currency, rounding), m.currency)


def negate_money(m):
    """Returns the amount with its sign flipped."""
    return Money(-m.amount, m.currency)


def sum_money(items, currency="USD"):
    """Adds a sequence of amounts; an empty sequence gives zero in the given currency."""
    total = zero(currency)
    for item in items:
        total = add_money(total, item)
    return total


def compare_money(a, b):
    """Returns -1, 0 or 1 comparing two amounts of the same currency."""
    _same_currency(a, b)
    return (a.amount > b.amount) - (a.amount < b.amount)


def split_money(m, parts):
    """Splits an amount into equal parts and gives the left over minor units to the first parts."""
    if parts < 1:
        raise MoneyError("parts must be at least 1")
    unit = Decimal(1).scaleb(-currency_exponent(m.currency))
    minor = int((m.amount / unit).to_integral_value(rounding=ROUND_HALF_EVEN))
    base, extra = divmod(minor, parts)
    return [Money((base + (1 if i < extra else 0)) * unit, m.currency) for i in range(parts)]


def allocate_money(m, ratios):
    """Allocates an amount across ratios so that the pieces add up to exactly the amount."""
    total = sum(ratios)
    if total <= 0:
        raise MoneyError("ratios must add up to more than zero")
    unit = Decimal(1).scaleb(-currency_exponent(m.currency))
    minor = int((m.amount / unit).to_integral_value())
    shares = [minor * r // total for r in ratios]
    leftover = minor - sum(shares)
    for i in range(leftover):
        shares[i % len(shares)] += 1
    return [Money(s * unit, m.currency) for s in shares]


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


def format_money(m, style="symbol", thousands=True):
    """Formats an amount as `$1,234.50` (symbol), `USD 1,234.50` (code) or `1234.50` (plain)."""
    exponent = currency_exponent(m.currency)
    body = "{:,.{p}f}".format(abs(m.amount), p=exponent) if thousands else "{:.{p}f}".format(abs(m.amount), p=exponent)
    sign = "-" if m.amount < 0 else ""
    if style == "plain":
        return sign + body
    if style == "code":
        return "%s%s %s" % (sign, m.currency, body)
    if style == "symbol":
        return sign + CURRENCIES[m.currency][2] + body
    raise MoneyError("unknown style: " + style)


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


def convert_invoice(invoice, target):
    """Returns a new draft invoice with every unit price of another invoice converted to a currency."""
    copy = Invoice(next_number("invoice"), invoice.customer, target, invoice.region, issued=invoice.issued, terms=invoice.terms)
    for line in invoice.lines:
        price = convert_money(line.unit_price, target)
        copy.lines.append(LineItem(line.sku, line.description, line.quantity, price, line.tax_category, line.discount_percent))
    _audit("invoice_converted", number=copy.number, source=invoice.number, target=target)
    return copy


# ----------------------------------------------------------------------------
# Tax
# ----------------------------------------------------------------------------

TAX_TABLE = {
    "US-CA": {"standard": Decimal("0.0725"), "reduced": Decimal("0.0"), "digital": Decimal("0.0725")},
    "US-NY": {"standard": Decimal("0.04"), "reduced": Decimal("0.0"), "digital": Decimal("0.04")},
    "US-TX": {"standard": Decimal("0.0625"), "reduced": Decimal("0.0"), "digital": Decimal("0.0625")},
    "US-OR": {"standard": Decimal("0.0"), "reduced": Decimal("0.0"), "digital": Decimal("0.0")},
    "DE": {"standard": Decimal("0.19"), "reduced": Decimal("0.07"), "digital": Decimal("0.19")},
    "FR": {"standard": Decimal("0.20"), "reduced": Decimal("0.055"), "digital": Decimal("0.20")},
    "ES": {"standard": Decimal("0.21"), "reduced": Decimal("0.10"), "digital": Decimal("0.21")},
    "IT": {"standard": Decimal("0.22"), "reduced": Decimal("0.10"), "digital": Decimal("0.22")},
    "NL": {"standard": Decimal("0.21"), "reduced": Decimal("0.09"), "digital": Decimal("0.21")},
    "SE": {"standard": Decimal("0.25"), "reduced": Decimal("0.12"), "digital": Decimal("0.25")},
    "GB": {"standard": Decimal("0.20"), "reduced": Decimal("0.05"), "digital": Decimal("0.20")},
    "CA-ON": {"standard": Decimal("0.13"), "reduced": Decimal("0.05"), "digital": Decimal("0.13")},
    "CA-BC": {"standard": Decimal("0.12"), "reduced": Decimal("0.05"), "digital": Decimal("0.12")},
    "AU": {"standard": Decimal("0.10"), "reduced": Decimal("0.0"), "digital": Decimal("0.10")},
    "JP": {"standard": Decimal("0.10"), "reduced": Decimal("0.08"), "digital": Decimal("0.10")},
    "IN": {"standard": Decimal("0.18"), "reduced": Decimal("0.05"), "digital": Decimal("0.18")},
    "NONE": {"standard": Decimal("0.0"), "reduced": Decimal("0.0"), "digital": Decimal("0.0")},
}
EU_REGIONS = frozenset(["DE", "FR", "ES", "IT", "NL", "SE"])


def known_region(region):
    """Returns True when the region has an entry in the tax table."""
    return region in TAX_TABLE


def tax_rate(region, category="standard"):
    """Returns the tax rate for a region and a line category."""
    if region not in TAX_TABLE:
        raise MoneyError("unknown tax region: " + region)
    rates = TAX_TABLE[region]
    if category not in rates:
        raise MoneyError("unknown tax category: " + category)
    return rates[category]


def tax_on(amount, region, category="standard", inclusive=False):
    """Returns the tax on an amount; with inclusive=True the amount already contains the tax."""
    rate = tax_rate(region, category)
    if inclusive:
        return sub_money(amount, scale_money(amount, Decimal(1) / (1 + rate)))
    return scale_money(amount, rate)


def reverse_charge_applies(seller_region, buyer_region, buyer_is_business):
    """Tells whether the buyer accounts for the tax: a business buying across two EU countries."""
    if not buyer_is_business:
        return False
    return seller_region in EU_REGIONS and buyer_region in EU_REGIONS and seller_region != buyer_region


def tax_breakdown(lines, region):
    """Returns the tax per category for a list of line items, as a dict of category to Money."""
    result = {}
    for line in lines:
        total = line_total(line)
        tax = tax_on(total, region, line.tax_category)
        current = result.get(line.tax_category)
        result[line.tax_category] = tax if current is None else add_money(current, tax)
    return result


def total_tax(lines, region):
    """Returns the tax of all lines in one amount."""
    parts = list(tax_breakdown(lines, region).values())
    if not parts:
        return zero("USD")
    return sum_money(parts, parts[0].currency)


def withholding(amount, percent):
    """Returns the amount withheld at a percentage, such as 15 for 15 percent."""
    return scale_money(amount, to_decimal(percent) / 100)


def effective_rate(lines, region):
    """Returns tax divided by subtotal for the lines, or zero for an empty subtotal."""
    base = subtotal_of(lines)
    if base.amount == 0:
        return Decimal(0)
    return total_tax(lines, region).amount / base.amount


# ----------------------------------------------------------------------------
# Discounts and coupons
# ----------------------------------------------------------------------------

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


# ----------------------------------------------------------------------------
# Invoices
# ----------------------------------------------------------------------------

PAYMENT_TERMS = {"due_on_receipt": 0, "net7": 7, "net15": 15, "net30": 30, "net45": 45, "net60": 60}
LATE_FEE_PERCENT = Decimal("1.5")
STATUSES = ("draft", "final", "paid", "void")
MAX_INVOICE_TOTAL = Decimal("100000.00")


@dataclass
class LineItem:
    """One invoiced product or service."""
    sku: str
    description: str
    quantity: int
    unit_price: Money
    tax_category: str = "standard"
    discount_percent: Decimal = Decimal(0)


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


def line_total(line):
    """Returns quantity times unit price less the line's own percentage discount."""
    gross = scale_money(line.unit_price, line.quantity)
    return sub_money(gross, scale_money(gross, to_decimal(line.discount_percent) / 100))


def subtotal_of(lines):
    """Adds up the totals of a list of lines; the currency is the first line's currency."""
    if not lines:
        return zero("USD")
    return sum_money([line_total(line) for line in lines], lines[0].unit_price.currency)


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


def due_date(invoice):
    """Returns the date the invoice falls due."""
    return invoice.issued + timedelta(days=PAYMENT_TERMS[invoice.terms])


def invoice_totals(invoice, today=None):
    """Returns subtotal, discount, tax and total of an invoice as a dict of Money."""
    subtotal = subtotal_of(invoice.lines) if invoice.lines else zero(invoice.currency)
    discount, _used = apply_coupons(invoice.lines, invoice.coupons, today) if invoice.lines else (zero(invoice.currency), [])
    tax = total_tax(invoice.lines, invoice.region) if invoice.lines else zero(invoice.currency)
    if subtotal.amount > 0 and discount.amount > 0:
        tax = scale_money(tax, (subtotal.amount - discount.amount) / subtotal.amount)
    total = add_money(sub_money(subtotal, discount), tax)
    return {"subtotal": subtotal, "discount": discount, "tax": tax, "total": total}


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


def describe_invoice(invoice):
    """Returns one line about an invoice: number, customer, status and its first rendered line."""
    first = render_line(invoice.lines[0]).strip() if invoice.lines else "(no lines)"
    return "%s %s [%s] %s" % (invoice.number, invoice.customer, invoice.status, first)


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


def credit_note(invoice, skus):
    """Creates a draft invoice with negative lines that reverse the given skus of another invoice."""
    note = Invoice(next_number("credit"), invoice.customer, invoice.currency, invoice.region, issued=invoice.issued, terms="due_on_receipt")
    for line in invoice.lines:
        if line.sku in skus:
            negative = LineItem(line.sku, "Credit: " + line.description, line.quantity, negate_money(line.unit_price), line.tax_category, line.discount_percent)
            note.lines.append(negative)
    _audit("credit_created", number=note.number, against=invoice.number)
    return note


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


# ----------------------------------------------------------------------------
# Rendering
# ----------------------------------------------------------------------------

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


def aging_report(invoices, today):
    """Groups final invoices by aging bucket and returns bucket to list of invoice numbers."""
    report = {"current": [], "1-30": [], "31-60": [], "61+": []}
    for invoice in invoices:
        if invoice.status == "final":
            report[aging_bucket(invoice, today)].append(invoice.number)
    return report


# ----------------------------------------------------------------------------
# Validation
# ----------------------------------------------------------------------------

def validate_line(line):
    """Returns a list of problems found in one line item."""
    problems = []
    if not line.sku:
        problems.append("line without sku")
    if line.quantity < 1:
        problems.append("%s: quantity below 1" % line.sku)
    if line.unit_price.amount < 0:
        problems.append("%s: negative price" % line.sku)
    if not (0 <= line.discount_percent <= 100):
        problems.append("%s: discount outside 0-100" % line.sku)
    return problems


def validate_invoice(invoice):
    """Returns a list of problems that stop an invoice from being finalized."""
    problems = []
    if not invoice.customer.strip():
        problems.append("missing customer")
    if invoice.currency not in CURRENCIES:
        problems.append("unknown currency " + invoice.currency)
    if not known_region(invoice.region):
        problems.append("unknown region " + invoice.region)
    if not invoice.lines:
        problems.append("no lines")
    for line in invoice.lines:
        problems.extend(validate_line(line))
        if line.unit_price.currency != invoice.currency:
            problems.append("%s: price currency differs from invoice" % line.sku)
    for code in invoice.coupons:
        try:
            get_coupon(code)
        except KeyError:
            problems.append("unknown coupon " + code)
    if not problems and invoice_totals(invoice)["total"].amount > MAX_INVOICE_TOTAL:
        problems.append("total above %s" % MAX_INVOICE_TOTAL)
    return problems
