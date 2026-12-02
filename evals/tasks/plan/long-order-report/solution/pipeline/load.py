"""Reads and validates the rows of the orders file."""
import csv
import re
from datetime import date
from decimal import Decimal, InvalidOperation


class RowError(ValueError):
    """A row of the orders file that cannot be used."""


def parse_row(raw, line):
    """Validates one raw CSV row and returns it with a Decimal amount.

    @param raw - the row as a dict of strings
    @param line - its line number in the file, used in error messages
    """
    currency = raw["currency"].strip().upper()
    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise RowError(f"line {line}: bad currency {currency!r}")
    text = raw["date"].strip()
    match = re.fullmatch(r"(\d\d)/(\d\d)/(\d{4})", text)
    if match:
        text = f"{match.group(3)}-{match.group(1)}-{match.group(2)}"
    try:
        date.fromisoformat(text)
    except ValueError:
        raise RowError(f"line {line}: bad date {raw['date']!r}")
    try:
        amount = Decimal(raw["amount"])
    except InvalidOperation:
        raise RowError(f"line {line}: bad amount {raw['amount']!r}")
    return {"id": raw["id"], "customer": raw["customer"], "date": text, "currency": currency, "amount": amount}


def load_orders(path):
    """Reads the orders file and returns (rows, errors), where errors lists RowError messages."""
    rows, errors = [], []
    with open(path, encoding="utf-8", newline="") as handle:
        for index, raw in enumerate(csv.DictReader(handle), start=2):
            try:
                rows.append(parse_row(raw, index))
            except RowError as problem:
                errors.append(str(problem))
    return rows, errors
