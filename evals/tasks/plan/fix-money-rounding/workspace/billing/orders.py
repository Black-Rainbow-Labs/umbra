"""Loads orders from data/orders/*.json."""

import json


def load_order(path):
    """Returns the invoice dict stored in a JSON order file."""
    with open(path, encoding="utf8") as handle:
        return json.load(handle)
