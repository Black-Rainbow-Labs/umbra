"""Price calculations that come before an invoice: discounts and quantity breaks."""

from billing.money import round_money


def discounted_price(price, percent):
    """Returns a unit price reduced by `percent`, rounded to cents."""
    return round_money(price * (1 - percent / 100))


def bulk_price(unit_price, qty):
    """Returns the total price of `qty` units: 10 percent off from 10 units, 20 percent from 50."""
    percent = 20 if qty >= 50 else 10 if qty >= 10 else 0
    return round_money(qty * discounted_price(unit_price, percent))
