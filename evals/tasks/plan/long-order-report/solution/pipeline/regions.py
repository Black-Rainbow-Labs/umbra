"""Groups the customer totals by country."""
import csv
import os
from decimal import Decimal


def load_countries(path):
    """Returns {customer id: country code} from data/customers.csv, or {} when the file is missing.

    Ids are compared in upper case without spaces and country codes are upper case without spaces.
    """
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8", newline="") as handle:
        return {row["customer"].strip().upper(): row["country"].strip().upper() for row in csv.DictReader(handle)}


def region_rows(totals, countries):
    """Returns one row per country with its customer count, gross total and net total.

    Customers that have no row in the customers file are counted under ZZ. Rows are sorted by net
    total, highest first, then by country.

    @param totals - the list from customer_totals
    @param countries - {customer id: country code}
    """
    groups = {}
    for row in totals:
        country = countries.get(row["customer"].strip().upper(), "ZZ")
        group = groups.setdefault(country, {"country": country, "customers": 0, "gross": Decimal("0"), "net": Decimal("0")})
        group["customers"] += 1
        group["gross"] += Decimal(row["gross"])
        group["net"] += Decimal(row["net"])
    rows = sorted(groups.values(), key=lambda g: (-g["net"], g["country"]))
    return [{"country": g["country"], "customers": g["customers"], "gross": f"{g['gross']:.2f}", "net": f"{g['net']:.2f}"} for g in rows]
