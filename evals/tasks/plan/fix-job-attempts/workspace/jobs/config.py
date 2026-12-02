"""Loads the runner configuration from a JSON file, with defaults."""

import json
import os

DEFAULTS = {"workers": 2, "poll_seconds": 1.0}


def load_config(path=None):
    """Returns the defaults overlaid with the values in the JSON file at `path`, if it exists."""
    config = dict(DEFAULTS)
    if path and os.path.exists(path):
        with open(path, encoding="utf8") as handle:
            config.update(json.load(handle))
    return config
