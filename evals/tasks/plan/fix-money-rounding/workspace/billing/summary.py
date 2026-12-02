"""A summary over many orders: the grand total and the average order total."""

from decimal import Decimal, ROUND_HALF_EVEN

from billing.invoice import total


def summarize(invoices):
    """Returns {"orders": n, "grand_total": x, "average": y}, amounts rounded to cents."""
    totals = [total(invoice) for invoice in invoices]
    grand = sum((Decimal(repr(value)) for value in totals), Decimal(0))
    average = grand / len(totals) if totals else Decimal(0)
    cents = Decimal("0.01")
    return {"orders": len(totals), "grand_total": float(grand.quantize(cents, rounding=ROUND_HALF_EVEN)), "average": float(average.quantize(cents, rounding=ROUND_HALF_EVEN))}
