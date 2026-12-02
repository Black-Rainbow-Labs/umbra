"""Settings. Every setting is an environment variable with an entry in DEFAULTS (values are strings), read through get()."""

import os

DEFAULTS = {
    "UPLOAD_MAX_MB": "5",
    "UPLOAD_QUOTA_MB": "20",
    "UPLOAD_ALLOWED_EXTENSIONS": "png,jpg,pdf,txt",
}


def get(name):
    """Returns the value of a setting: the environment variable when set, otherwise its default."""
    return os.environ.get(name, DEFAULTS[name])
