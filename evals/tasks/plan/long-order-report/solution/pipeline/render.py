"""Formats the report text."""
from decimal import Decimal


def money(text):
    """Formats a decimal text with thousands separators and two decimals."""
    return f"{Decimal(text):,.2f}"


def render_report(totals, batch, adjustment_count):
    """Returns the report text.

    @param totals - the list from customer_totals
    @param batch - {"id": ..., "currency": ...}
    @param adjustment_count - how many adjustments were applied
    """
    lines = [f"Batch {batch['id']}: {len(totals)} customers in {batch['currency']}"]
    for row in totals:
        line = f"{row['customer']}  gross {money(row['gross'])}  discount {row['pct']}%  net {money(row['net'])}"
        if Decimal(row["adjustment"]) != 0:
            line += f"  adjustment {'+' if Decimal(row['adjustment']) > 0 else ''}{money(row['adjustment'])}"
        lines.append(line)
    lines.append(f"Adjustments applied: {adjustment_count}")
    return "\n".join(lines) + "\n"
