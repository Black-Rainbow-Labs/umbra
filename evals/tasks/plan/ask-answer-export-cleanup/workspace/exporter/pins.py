"""Pinned exports: names listed one per line in `.pinned` inside the exports folder."""

import os

from .config import export_dir


def read_pins():
    """Returns the set of pinned file names."""
    path = os.path.join(export_dir(), ".pinned")
    if not os.path.exists(path):
        return set()
    with open(path, encoding="utf-8") as handle:
        return {line.strip() for line in handle if line.strip()}


def write_pins(names):
    """Writes the set of pinned names back to `.pinned`, sorted."""
    os.makedirs(export_dir(), exist_ok=True)
    with open(os.path.join(export_dir(), ".pinned"), "w", encoding="utf-8") as handle:
        handle.write("".join(f"{name}\n" for name in sorted(names)))
