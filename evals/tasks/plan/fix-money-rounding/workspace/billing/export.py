"""CSV export of an invoice."""

from billing.invoice import tax, total
from billing.money import round_money


def to_csv(invoice):
    """Returns CSV text with one row per line, then the tax and total rows, amounts as 12.50."""
    rows = ["name,amount"]
    for line in invoice["lines"]:
        rows.append(f"{line['name']},%.2f" % (line["qty"] * line["unit_price"]))
    rows.append(f"tax,{round_money(tax(invoice)):.2f}")
    rows.append(f"total,{round_money(total(invoice)):.2f}")
    return "\n".join(rows) + "\n"
