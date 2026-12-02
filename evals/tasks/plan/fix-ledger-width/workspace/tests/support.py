"""Test helpers."""

import os
import tempfile

from ledger import reader, writer


def round_trip(records):
    """Writes the records to a temporary ledger file and returns what the reader gets back."""
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, "l.dat")
        writer.write_ledger(path, records)
        return reader.read_ledger(path)
