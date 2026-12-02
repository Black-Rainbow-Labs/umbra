"""Settings. Every setting is an environment variable with an entry in DEFAULTS, read through get()."""

import os

DEFAULTS = {
    "API_LOG_LEVEL": "info",
    "API_MAX_ITEMS": "1000",
    "API_RATE_LIMIT": "5",
}


def get(name):
    """Returns the value of a setting: the environment variable when set, otherwise its default."""
    return os.environ.get(name, DEFAULTS[name])
