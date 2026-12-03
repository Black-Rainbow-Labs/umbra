"""Command line for one invoice: add, remove, close, total."""

from __future__ import annotations

from billing.errors import BillingError
from billing.invoice import Invoice, add_line, close_invoice, remove_line, total_cents
from billing.pricing import total_in


def run(argv: list[str], invoice: Invoice) -> str:
    """Run one command against the invoice and return the answer text."""
    command, *args = argv
    if command == "add":
        add_line(invoice, args[0], int(args[1]), int(args[2]))
        return f"added {args[0]}"
    if command == "remove":
        remove_line(invoice, args[0])
        return f"removed {args[0]}"
    if command == "close":
        close_invoice(invoice)
        return "closed"
    if command == "total":
        cents = total_in(invoice, args[0]) if args else total_cents(invoice)
        return str(cents)
    return f"unknown command: {command}"


def main(argv: list[str], invoice: Invoice) -> tuple[int, str]:
    """Run a command and return (exit code, output).

    A failure gives exit code 2 and the output `error: <message>`.
    """
    try:
        return 0, run(argv, invoice)
    except (BillingError, ValueError) as exc:
        message = exc.args[0] if exc.args else str(exc)
        return 2, f"error: {message}"
