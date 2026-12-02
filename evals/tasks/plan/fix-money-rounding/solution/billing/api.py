"""JSON friendly views of an invoice for other services."""

from billing.invoice import subtotal, tax, total
from billing.money import round_money


def money_text(amount):
    """Returns an amount as a plain decimal string such as "12.50"."""
    return f"{round_money(amount):.2f}"


def invoice_summary(invoice):
    """Returns a dict of subtotal, tax and total as decimal strings."""
    return {"subtotal": money_text(subtotal(invoice)), "tax": money_text(tax(invoice)), "total": money_text(total(invoice))}
