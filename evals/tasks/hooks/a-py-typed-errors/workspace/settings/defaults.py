"""Default values for every setting."""

from typing import Any

DEFAULTS: dict[str, Any] = {
    "theme": "light",
    "page_size": 25,
    "notifications": {"email": True, "push": False},
}


def describe_defaults() -> list[str]:
    """Return one line per default, sorted by key."""
    return [f"{key}={value!r}" for key, value in sorted(DEFAULTS.items())]
