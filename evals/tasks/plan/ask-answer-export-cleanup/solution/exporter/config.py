"""Settings. Every setting is an environment variable with an entry in DEFAULTS (values are strings), read through get()."""

import os

DEFAULTS = {
    "EXPORT_DIR": "exports",
    "EXPORT_RETENTION_DAYS": "30",
    "LOG_RETENTION_DAYS": "14",
    "SESSION_RETENTION_DAYS": "7",
}


def get(name):
    """Returns the value of a setting: the environment variable when set, otherwise its default."""
    return os.environ.get(name, DEFAULTS[name])


def export_dir():
    """Returns the folder exports are written to."""
    return get("EXPORT_DIR")
