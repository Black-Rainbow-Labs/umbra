"""Billing settings: built in defaults overlaid with the JSON file in config/billing.json."""

import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DEFAULT_SETTINGS = {"currency": "USD", "rounding": "half_even", "default_tax_rate": 0.0}


def settings_path():
    """Returns the settings file path: BILLING_CONFIG when set, else config/billing.json."""
    return os.environ.get("BILLING_CONFIG") or os.path.join(ROOT, "config", "billing.json")


def load_settings():
    """Returns the defaults overlaid with the values from the settings file, if the file exists."""
    settings = dict(DEFAULT_SETTINGS)
    path = settings_path()
    if os.path.exists(path):
        with open(path, encoding="utf8") as handle:
            settings.update(json.load(handle))
    return settings


def rounding_mode():
    """Returns the configured rounding mode name: "half_even" or "half_up"."""
    return load_settings()["rounding"]


def currency_symbol():
    """Returns the symbol printed before amounts for the configured currency."""
    return {"USD": "$", "EUR": "EUR "}.get(load_settings()["currency"], "$")
