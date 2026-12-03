"""Reading and writing the settings file."""

import copy
import json
from pathlib import Path
from typing import Any

from settings.defaults import DEFAULTS


def load_settings(path: str) -> dict[str, Any]:
    """Return the defaults overridden by the JSON object in the file at path."""
    settings = copy.deepcopy(DEFAULTS)
    try:
        with open(path, encoding="utf-8") as handle:
            loaded = json.load(handle)
    except (FileNotFoundError, json.JSONDecodeError):
        return settings
    if isinstance(loaded, dict):
        settings.update(loaded)
    return settings


def save_settings(path: str, settings: dict[str, Any]) -> None:
    """Write the settings as indented JSON, creating missing parent folders."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(settings, indent=2) + "\n", encoding="utf-8")
