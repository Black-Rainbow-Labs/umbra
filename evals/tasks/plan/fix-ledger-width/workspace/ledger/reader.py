"""Reads a fixed width ledger file."""

from ledger import layout


def parse_line(line):
    """Splits one record line into a dict of field name to value; the amount becomes a float."""
    record, start = {}, 0
    for name, width in layout.FIELDS:
        record[name] = line[start:start + width].strip()
        start += width
    record["amount"] = float(record["amount"])
    return record


def read_ledger(path):
    """Returns the list of records in a ledger file; raises ValueError when the layout differs."""
    with open(path, encoding="utf8") as handle:
        lines = handle.read().splitlines()
    if not lines or lines[0] != layout.schema_line():
        raise ValueError(f"schema mismatch in {path}")
    return [parse_line(line) for line in lines[1:] if line.strip()]
