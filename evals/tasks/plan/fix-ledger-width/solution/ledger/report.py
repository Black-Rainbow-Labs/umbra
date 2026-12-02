"""A printed statement of a ledger."""


def statement(records):
    """Returns the statement text: one line per record with the amount right aligned, then a total line.

    The amount column is as wide as the widest amount, including the total, so every line has the same width.
    """
    total = sum(record["amount"] for record in records)
    amounts = [f"{record['amount']:,.2f}" for record in records] + [f"{total:,.2f}"]
    width = max(9, max(len(text) for text in amounts))
    lines = [f"{record['date']}  {record['account']:<12}  {text:>{width}}" for record, text in zip(records, amounts)]
    lines.append(f"{'TOTAL':<24}  {amounts[-1]:>{width}}")
    return "\n".join(lines)
