"""Customer totals, discount tiers and adjustments."""
import csv
import os
from decimal import Decimal, ROUND_HALF_UP

CENTS = Decimal("0.01")


def cents(value):
    """Rounds a Decimal to cents, halves up."""
    return value.quantize(CENTS, rounding=ROUND_HALF_UP)


def pick_pct(gross, tiers):
    """Returns the discount percentage for a gross total.

    @param gross - the gross total of a customer
    @param tiers - the tier list of the config, ascending by min
    """
    pct = 0
    for tier in tiers:
        if gross >= Decimal(str(tier["min"])):
            pct = tier["pct"]
    return pct


def load_adjustments(path):
    """Returns {customer: Decimal} from the adjustments file, or {} when there is none."""
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8", newline="") as handle:
        return {row["customer"]: Decimal(row["amount"]) for row in csv.DictReader(handle)}


def customer_totals(rows, tiers, adjustments):
    """Returns one dict per customer with gross, pct and net, best net first.

    @param rows - converted rows with a `base_amount` text
    @param tiers - the tier list of the config
    @param adjustments - {customer: Decimal} credits and debits
    """
    gross = {}
    for row in rows:
        gross[row["customer"]] = gross.get(row["customer"], Decimal("0")) + Decimal(row["base_amount"])
    result = []
    for customer, total in gross.items():
        pct = pick_pct(total, tiers)
        net = cents(total * (100 - pct) / 100) + adjustments.get(customer, Decimal("0"))
        adjustment = adjustments.get(customer, Decimal("0"))
        result.append({"customer": customer, "gross": str(cents(total)), "pct": pct, "adjustment": str(cents(adjustment)), "net": str(net)})
    return sorted(result, key=lambda r: (-Decimal(r["net"]), r["customer"]))
