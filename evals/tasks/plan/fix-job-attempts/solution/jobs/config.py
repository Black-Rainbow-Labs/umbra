"""Loads the runner configuration from a JSON file, with defaults."""

import json
import os

DEFAULTS = {"workers": 2, "poll_seconds": 1.0, "max_attempts": 5}


def load_config(path=None):
    """Returns the defaults overlaid with the values in the JSON file at `path`, if it exists."""
    config = dict(DEFAULTS)
    if path and os.path.exists(path):
        with open(path, encoding="utf8") as handle:
            config.update(json.load(handle))
    return config


def max_attempts(config=None):
    """Returns the attempt limit from a loaded config dict; the defaults are used when it is None."""
    return (config if config is not None else load_config())["max_attempts"]
