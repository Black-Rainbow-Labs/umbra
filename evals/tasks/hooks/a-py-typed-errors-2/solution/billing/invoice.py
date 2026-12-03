"""Invoices: a customer, a list of lines and a closed flag."""

from __future__ import annotations

from typing import Any

from billing.errors import InvalidQuantityError, InvoiceClosedError, UnknownLineError

Invoice = dict[str, Any]


def new_invoice(customer: str) -> Invoice:
    """Return an open invoice with no lines."""
    return {"customer": customer, "lines": [], "closed": False}


def add_line(invoice: Invoice, sku: str, qty: int, unit_cents: int) -> Invoice:
    """Add a line, or add to the quantity of the line that has the same sku."""
    if invoice["closed"]:
        raise InvoiceClosedError("invoice is closed")
    if qty < 1:
        raise InvalidQuantityError(f"quantity must be at least 1, got {qty}")
    for line in invoice["lines"]:
        if line["sku"] == sku:
            line["qty"] += qty
            return invoice
    invoice["lines"].append({"sku": sku, "qty": qty, "unit_cents": unit_cents})
    return invoice


def remove_line(invoice: Invoice, sku: str) -> Invoice:
    """Remove the line with the sku."""
    if invoice["closed"]:
        raise InvoiceClosedError("invoice is closed")
    remaining = [line for line in invoice["lines"] if line["sku"] != sku]
    if len(remaining) == len(invoice["lines"]):
        raise UnknownLineError(f"no line with sku {sku}")
    invoice["lines"] = remaining
    return invoice


def close_invoice(invoice: Invoice) -> Invoice:
    """Mark the invoice as closed. Closing a closed invoice does nothing."""
    invoice["closed"] = True
    return invoice


def total_cents(invoice: Invoice) -> int:
    """Return the sum of qty times unit_cents over the lines."""
    return sum(line["qty"] * line["unit_cents"] for line in invoice["lines"])
