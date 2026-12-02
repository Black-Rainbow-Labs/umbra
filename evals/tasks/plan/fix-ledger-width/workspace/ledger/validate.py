"""Checks a record before it is written."""

import re


def validate_record(record):
    """Raises ValueError when a record has a bad date, an empty account or a negative amount."""
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", record["date"]):
        raise ValueError(f"bad date: {record['date']}")
    if not record["account"]:
        raise ValueError("empty account")
    if record["amount"] < 0:
        raise ValueError("negative amount")
