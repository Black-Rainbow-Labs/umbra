"""Tax report over a list of invoices."""

from billing.invoice import tax
from billing.money import round_money, sum_money


def tax_by_rate(invoices):
    """Returns a dict of tax rate to the total tax collected at that rate, rounded to cents."""
    buckets = {}
    for invoice in invoices:
        buckets.setdefault(invoice["tax_rate"], []).append(tax(invoice))
    return {rate: sum_money(values) for rate, values in sorted(buckets.items())}


def average_tax_by_rate(invoices):
    """Returns a dict of tax rate to the average tax per invoice at that rate, rounded to cents."""
    buckets = {}
    for invoice in invoices:
        buckets.setdefault(invoice["tax_rate"], []).append(tax(invoice))
    return {rate: round_money(sum(values) / len(values)) for rate, values in sorted(buckets.items())}
