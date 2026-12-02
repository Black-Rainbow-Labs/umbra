"""Price calculations that come before an invoice: discounts and quantity breaks."""


def discounted_price(price, percent):
    """Returns a unit price reduced by `percent`, rounded to cents."""
    return round(price * (1 - percent / 100), 2)


def bulk_price(unit_price, qty):
    """Returns the total price of `qty` units: 10 percent off from 10 units, 20 percent from 50."""
    percent = 20 if qty >= 50 else 10 if qty >= 10 else 0
    return round(qty * discounted_price(unit_price, percent), 2)
