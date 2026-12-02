"""Record of destructive actions."""

import os

from .config import export_dir

ACTIONS = []


def record(action, path):
    """Remembers (action, file name) in ACTIONS and appends `action name` to audit.log in the exports folder."""
    name = os.path.basename(path)
    ACTIONS.append((action, name))
    with open(os.path.join(export_dir(), "audit.log"), "a", encoding="utf-8") as handle:
        handle.write(f"{action} {name}\n")
