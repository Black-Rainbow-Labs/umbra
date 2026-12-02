"""Formats the report text."""


def render_report(totals, batch):
    """Returns the report text.

    @param totals - the list from customer_totals
    @param batch - {"id": ..., "currency": ...}
    """
    lines = ["Order report"]
    for row in totals:
        lines.append(f"{row['customer']}  gross {row['gross']}  discount {row['pct']}%  net {row['net']}")
    return "\n".join(lines) + "\n"
