"""The column layout of a ledger file. Every record line is these fields, left to right."""

from ledger._layout_gen import FIELDS


def schema_line():
    """Returns the header line that names the layout, for example `SCHEMA date:10 account:12 ...`."""
    return "SCHEMA " + " ".join(f"{name}:{width}" for name, width in FIELDS)


def record_width():
    """Returns the total width of one record line."""
    return sum(width for _, width in FIELDS)


def field_width(name):
    """Returns the width of the named field."""
    return dict(FIELDS)[name]
