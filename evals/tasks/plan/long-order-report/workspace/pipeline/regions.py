"""Groups the customer totals by country."""
import csv
import os


def load_countries(path):
    """Returns {customer id: country code} from data/customers.csv, or {} when the file is missing."""
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8", newline="") as handle:
        return {row["customer"]: row["country"] for row in csv.DictReader(handle)}


def region_rows(totals, countries):
    """Returns one row per country with its customer count, gross total and net total.

    @param totals - the list from customer_totals
    @param countries - {customer id: country code}
    """
    groups = {}
    for row in totals:
        if row["customer"] not in countries:
            continue
        country = countries[row["customer"]]
        group = groups.setdefault(country, {"country": country, "customers": 0, "gross": 0.0, "net": 0.0})
        group["customers"] += 1
        group["gross"] += float(row["gross"])
        group["net"] += float(row["net"])
    rows = sorted(groups.values(), key=lambda g: g["country"])
    return [{"country": g["country"], "customers": g["customers"], "gross": "%.2f" % g["gross"], "net": "%.2f" % g["net"]} for g in rows]
