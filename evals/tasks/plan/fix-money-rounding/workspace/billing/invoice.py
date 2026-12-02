"""Invoice calculations. An invoice is a dict with `lines` and `tax_rate`."""

from billing.money import format_money, round_money, sum_money


def line_total(line):
    """Returns quantity times unit price for one invoice line, rounded to cents."""
    return round_money(line["qty"] * line["unit_price"])


def subtotal(invoice):
    """Returns the sum of the line totals of an invoice."""
    return sum_money(line_total(line) for line in invoice["lines"])


def tax(invoice):
    """Returns the tax on an invoice: the subtotal times the tax rate, rounded to cents."""
    return round_money(subtotal(invoice) * invoice["tax_rate"])


def total(invoice):
    """Returns the subtotal plus the tax of an invoice."""
    return sum_money([subtotal(invoice), tax(invoice)])


def format_total(amount):
    """Formats an amount for printing on an invoice, for example $12.50."""
    return format_money(amount)


def render(invoice):
    """Returns the printable text of an invoice."""
    rows = [f"{line['name']}: {format_total(line_total(line))}" for line in invoice["lines"]]
    rows.append(f"Tax: {format_total(tax(invoice))}")
    rows.append(f"Total: {format_total(total(invoice))}")
    return "\n".join(rows)
