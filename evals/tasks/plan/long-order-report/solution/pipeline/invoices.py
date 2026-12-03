"""Builds the invoice rows and the carryover list."""
from datetime import date, timedelta
from decimal import Decimal


def last_order_dates(rows):
    """Returns {customer: latest date text} for the converted rows.

    @param rows - rows of out/converted.csv
    """
    found = {}
    for row in rows:
        found[row["customer"]] = max(found.get(row["customer"], row["date"]), row["date"])
    return found


def due_date(issued, holidays):
    """Returns the due date text: 30 days after the issue date, moved to a day that is not a weekend or a holiday.

    @param issued - the issue date text
    @param holidays - a list of date texts that are not business days
    """
    day = date.fromisoformat(issued) + timedelta(days=30)
    while day.weekday() >= 5 or day.isoformat() in holidays:
        day += timedelta(days=1)
    return day.isoformat()


def is_below(row, minimum):
    """Tells whether a totals row has a net total under the minimum invoice (None means no minimum)."""
    return minimum is not None and Decimal(row["net"]) < Decimal(str(minimum))


def invoice_rows(totals, converted, batch, rate_table, holidays, minimum):
    """Returns one invoice row per customer at or over the minimum, in report order.

    @param totals - the list from customer_totals
    @param converted - rows of out/converted.csv
    @param batch - {"id": ..., "currency": ...}
    @param rate_table - the rate table code of config.json, or an empty text
    @param holidays - a list of date texts that are not business days
    @param minimum - min_invoice from config.json, or None
    """
    issued = last_order_dates(converted)
    rows = []
    for row in [r for r in totals if not is_below(r, minimum)]:
        day = issued[row["customer"]]
        rows.append({"invoice": f"INV-{batch['id']}-{len(rows) + 1:03d}", "customer": row["customer"], "net": row["net"],
                     "issued": day, "due": due_date(day, holidays), "rates": rate_table})
    return rows


def carryover_rows(totals, batch, minimum):
    """Returns the customers that are not invoiced because their net total is under the minimum.

    @param totals - the list from customer_totals
    @param batch - {"id": ..., "currency": ...}
    @param minimum - min_invoice from config.json, or None
    """
    return [{"customer": r["customer"], "net": r["net"], "from_batch": batch["id"]} for r in totals if is_below(r, minimum)]
