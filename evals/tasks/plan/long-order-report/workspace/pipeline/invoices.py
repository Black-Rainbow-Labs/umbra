"""Builds the invoice rows."""
from datetime import date, timedelta


def last_order_dates(rows):
    """Returns {customer: date text} for the converted rows.

    @param rows - rows of out/converted.csv
    """
    found = {}
    for row in rows:
        found[row["customer"]] = min(found.get(row["customer"], row["date"]), row["date"])
    return found


def due_date(issued):
    """Returns the due date text for an issue date text."""
    return (date.fromisoformat(issued) + timedelta(days=30)).isoformat()


def invoice_rows(totals, converted, batch, rate_table):
    """Returns one invoice row per customer, in report order.

    @param totals - the list from customer_totals
    @param converted - rows of out/converted.csv
    @param batch - {"id": ..., "currency": ...}
    @param rate_table - the rate table code of config.json, or an empty text
    """
    issued = last_order_dates(converted)
    rows = []
    for number, row in enumerate(totals):
        day = issued[row["customer"]]
        rows.append({"invoice": f"{batch['id']}-{number}", "customer": row["customer"], "net": row["net"],
                     "issued": day, "due": due_date(day), "rates": rate_table})
    return rows
