"""A summary over many orders: the grand total and the average order total."""

from billing.invoice import total
from billing.money import round_money, sum_money


def summarize(invoices):
    """Returns {"orders": n, "grand_total": x, "average": y}, amounts rounded to cents."""
    totals = [total(invoice) for invoice in invoices]
    grand = sum_money(totals)
    average = round_money(sum(totals) / len(totals)) if totals else 0.0
    return {"orders": len(totals), "grand_total": grand, "average": average}
