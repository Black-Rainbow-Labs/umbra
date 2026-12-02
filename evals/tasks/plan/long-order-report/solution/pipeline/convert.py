"""Converts order amounts to the base currency."""
from decimal import Decimal, ROUND_HALF_UP


def convert_amount(amount, currency, base, rates):
    """Returns the amount of an order in the base currency, rounded to cents.

    @param amount - the order amount
    @param currency - the currency of the order
    @param base - the base currency of the report
    @param rates - units of each currency per 1 USD
    """
    value = Decimal(str(amount))
    if currency != base:
        value = value * Decimal(str(rates[base])) / Decimal(str(rates[currency]))
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def convert_all(rows, base, rates):
    """Returns the rows with a `base_amount` text of two decimals added."""
    converted = []
    for row in rows:
        amount = convert_amount(row["amount"], row["currency"], base, rates)
        converted.append({**row, "base_amount": str(amount)})
    return converted


def dedupe_orders(rows):
    """Drops resent orders: a row with the same customer, date, currency and amount as an earlier row.

    @param rows - the loaded rows, in file order
    """
    seen, kept = set(), []
    for row in rows:
        key = (row["customer"], row["date"], row["currency"], row["amount"])
        if key not in seen:
            seen.add(key)
            kept.append(row)
    return kept
