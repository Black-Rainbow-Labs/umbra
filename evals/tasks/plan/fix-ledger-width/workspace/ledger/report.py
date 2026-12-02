"""A printed statement of a ledger."""

from ledger import layout


def statement(records):
    """Returns the statement text: one line per record with the amount right aligned, then a total line."""
    lines = []
    for record in records:
        lines.append(f"{record['date']}  {record['account']:<12}  {record['amount']:>9,.2f}")
    total = sum(record["amount"] for record in records)
    lines.append(f"{'TOTAL':<24}  {total:>9,.2f}")
    return "\n".join(lines)
