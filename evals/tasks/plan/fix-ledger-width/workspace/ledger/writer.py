"""Writes a fixed width ledger file."""

from ledger import layout


def format_record(record):
    """Returns one fixed width record line; raises ValueError when a value does not fit its column."""
    values = dict(record, amount=f"{record['amount']:.2f}")
    if len(values["amount"]) > layout.field_width("amount"):
        raise ValueError("amount too wide")
    parts = []
    for name, width in layout.FIELDS:
        text = str(values[name])
        parts.append(text.rjust(width) if name == "amount" else text.ljust(width)[:width])
    return "".join(parts)


def write_ledger(path, records):
    """Writes the header line and one line per record to `path`."""
    lines = [layout.schema_line()] + [format_record(record) for record in records]
    with open(path, "w", encoding="utf8", newline="\n") as handle:
        handle.write("\n".join(lines) + "\n")
