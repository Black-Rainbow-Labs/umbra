"""Converts order amounts to the base currency."""


def convert_amount(amount, currency, base, rates):
    """Returns the amount of an order in the base currency, rounded to cents.

    @param amount - the order amount
    @param currency - the currency of the order
    @param base - the base currency of the report
    @param rates - units of each currency per 1 USD
    """
    value = float(amount)
    if currency != base:
        value = value * rates[base] / rates[currency]
    return round(value, 2)


def convert_all(rows, base, rates):
    """Returns the rows with a `base_amount` text of two decimals added."""
    converted = []
    for row in rows:
        amount = convert_amount(row["amount"], row["currency"], base, rates)
        converted.append({**row, "base_amount": "%.2f" % amount})
    return converted
