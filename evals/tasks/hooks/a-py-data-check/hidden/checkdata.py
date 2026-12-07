"""Checks the CSV files in data/ against the rules in README.md and prints one line per problem.

Usage: python checkdata.py [project folder]. Exits 0 when the data is clean and 1 otherwise.
"""
import csv
import re
import sys
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path

STATUSES = {"new", "paid", "shipped", "cancelled"}
ORDER_COLUMNS = ["order_id", "customer_id", "sku", "qty", "unit_price", "line_total", "currency", "ordered_at", "ship_country", "status"]


def read_rows(path):
    """Reads a CSV file into a list of dicts, or returns None when the file is missing."""
    if not path.exists():
        return None
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def money(text):
    """Parses a decimal with exactly two places, or returns None when the text is not one."""
    if not re.fullmatch(r"\d+\.\d{2}", text or ""):
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def check_timestamp(text):
    """Returns a problem text when the value is not a UTC timestamp like 2026-12-01T09:05:00Z."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", text or ""):
        return f"ordered_at: {text!r} is not in the form YYYY-MM-DDTHH:MM:SSZ"
    try:
        datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return f"ordered_at: {text!r} is not a real date and time"
    return None


def check_quantity_and_money(row, product):
    """Checks qty, unit_price, line_total and currency of one order row."""
    problems = []
    qty = row["qty"]
    if not re.fullmatch(r"\d+", qty or "") or not 1 <= int(qty) <= 99:
        problems.append(f"qty: {qty!r} must be a whole number from 1 to 99")
    price = money(row["unit_price"])
    if price is None:
        problems.append(f"unit_price: {row['unit_price']!r} must have exactly two decimal places")
    elif product and price != Decimal(product["price"]):
        problems.append(f"unit_price: {row['unit_price']} but {row['sku']} costs {product['price']} in products.csv")
    total = money(row["line_total"])
    if total is None:
        problems.append(f"line_total: {row['line_total']!r} must have exactly two decimal places")
    elif price is not None and re.fullmatch(r"\d+", qty or "") and total != price * int(qty):
        problems.append(f"line_total: expected {price * int(qty)} ({qty} x {row['unit_price']}), found {row['line_total']}")
    if product and row["currency"] != product["currency"]:
        problems.append(f"currency: {row['currency']!r} but {row['sku']} is priced in {product['currency']}")
    return problems


def check_references(row, customers, products):
    """Checks customer_id, sku, ship_country and status of one order row."""
    problems = []
    customer = customers.get(row["customer_id"])
    if customer is None:
        problems.append(f"customer_id: {row['customer_id']!r} is not in customers.csv")
    elif row["ship_country"] != customer["country"]:
        problems.append(f"ship_country: {row['ship_country']!r} but the customer is in {customer['country']}")
    if row["sku"] not in products:
        problems.append(f"sku: {row['sku']!r} is not in products.csv")
    if row["status"] not in STATUSES:
        problems.append(f"status: {row['status']!r} must be one of {', '.join(sorted(STATUSES))}")
    return problems


def check_order(row, customers, products):
    """Returns every problem of one order row."""
    problems = []
    if not re.fullmatch(r"ORD-\d{5}", row["order_id"] or ""):
        problems.append(f"order_id: {row['order_id']!r} must look like ORD-10007")
    problems.extend(check_references(row, customers, products))
    problems.extend(check_quantity_and_money(row, products.get(row["sku"])))
    stamp = check_timestamp(row["ordered_at"])
    return problems + ([stamp] if stamp else [])


def check_sequence(rows):
    """Checks that order ids count up by one and that the rows are in time order."""
    problems = []
    for index in range(1, len(rows)):
        before, row = rows[index - 1], rows[index]
        if re.fullmatch(r"ORD-\d{5}", row["order_id"]) and re.fullmatch(r"ORD-\d{5}", before["order_id"]):
            if int(row["order_id"][4:]) != int(before["order_id"][4:]) + 1:
                problems.append(f"row {index + 2} ({row['order_id']}): order_id must follow {before['order_id']}")
        if row["ordered_at"] < before["ordered_at"]:
            problems.append(f"row {index + 2} ({row['order_id']}): ordered_at is earlier than the row above")
    return problems


def check_project(root):
    """Checks data/orders.csv against data/customers.csv and data/products.csv."""
    data = Path(root) / "data"
    orders, customers, products = read_rows(data / "orders.csv"), read_rows(data / "customers.csv"), read_rows(data / "products.csv")
    if orders is None or customers is None or products is None:
        return []
    by_customer = {row["customer_id"]: row for row in customers}
    by_sku = {row["sku"]: row for row in products}
    problems = []
    if orders and list(orders[0].keys()) != ORDER_COLUMNS:
        return [f"data/orders.csv: the header must be {','.join(ORDER_COLUMNS)}"]
    ragged = [i for i, row in enumerate(orders) if None in row or None in row.values()]
    if ragged:
        return [f"data/orders.csv row {i + 2}: the row does not have {len(ORDER_COLUMNS)} columns" for i in ragged]
    for index, row in enumerate(orders):
        problems.extend(f"data/orders.csv row {index + 2} ({row['order_id']}): {text}" for text in check_order(row, by_customer, by_sku))
    problems.extend(f"data/orders.csv {text}" for text in check_sequence(orders))
    seen = set()
    for row in orders:
        if row["order_id"] in seen:
            problems.append(f"data/orders.csv: duplicate order_id {row['order_id']}")
        seen.add(row["order_id"])
    return problems


if __name__ == "__main__":
    found = check_project(sys.argv[1] if len(sys.argv) > 1 else ".")
    print("\n".join(found))
    sys.exit(1 if found else 0)
