"""Prints the behavior of the billing package as JSON, for the hidden test."""

import json
import sys

sys.path.insert(0, sys.argv[1])

from billing import errors, invoice, pricing  # noqa: E402
from billing.cli import main  # noqa: E402


def outcome(call):
    """Return [class name, defining module, message] of the error a call raises, or ['none']."""
    try:
        call()
    except Exception as exc:  # noqa: BLE001
        return [type(exc).__name__, type(exc).__module__, str(exc.args[0]) if exc.args else str(exc),
                isinstance(exc, errors.BillingError)]
    return ["none"]


def build():
    """Return an invoice with one line."""
    inv = invoice.new_invoice("acme")
    invoice.add_line(inv, "A1", 2, 500)
    return inv


closed = build()
invoice.close_invoice(closed)
result = {
    "classes": {n: [issubclass(getattr(errors, n), errors.BillingError), getattr(errors, n).__module__]
                for n in ["UnknownLineError", "InvalidQuantityError", "InvoiceClosedError",
                          "UnknownCurrencyError"] if hasattr(errors, n)},
    "qty": outcome(lambda: invoice.add_line(build(), "B2", 0, 5)),
    "qty_negative": outcome(lambda: invoice.add_line(build(), "B2", -3, 5)),
    "closed_add": outcome(lambda: invoice.add_line(closed, "B2", 1, 5)),
    "closed_remove": outcome(lambda: invoice.remove_line(closed, "A1")),
    "unknown_line": outcome(lambda: invoice.remove_line(build(), "ZZ")),
    "currency": outcome(lambda: pricing.convert_cents(100, "XXX")),
    "ok_remove": invoice.total_cents(invoice.remove_line(build(), "A1")),
    "ok_convert": pricing.total_in(build(), "EUR"),
    "cli_add": main(["add", "B2", "3", "100"], build()),
    "cli_unknown_line": main(["remove", "ZZ"], build()),
    "cli_qty": main(["add", "B2", "0", "100"], build()),
    "cli_currency": main(["total", "XXX"], build()),
    "cli_closed": main(["add", "B2", "1", "100"], closed),
    "cli_not_a_number": main(["add", "B2", "many", "100"], build())[0],
    "cli_not_a_price": main(["add", "B2", "1", "free"], build())[0],
    "cli_total": main(["total"], build()),
    "cli_unknown_command": main(["frob"], build()),
}
print(json.dumps(result))
