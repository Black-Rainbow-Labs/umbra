"""Command line entry: invoice, csv and quote commands."""

import sys

import glob
import os

from billing import export, invoice, orders, pricing, summary
from billing.money import format_money


def main(argv):
    """Runs one command and prints its output; returns the exit code."""
    if len(argv) >= 2 and argv[0] == "invoice":
        print(invoice.render(orders.load_order(argv[1])))
    elif len(argv) >= 2 and argv[0] == "csv":
        sys.stdout.write(export.to_csv(orders.load_order(argv[1])))
    elif len(argv) == 3 and argv[0] == "quote":
        print(format_money(pricing.discounted_price(float(argv[1]), float(argv[2]))))
    elif len(argv) == 2 and argv[0] == "summary":
        invoices = [orders.load_order(path) for path in sorted(glob.glob(os.path.join(argv[1], "*.json")))]
        result = summary.summarize(invoices)
        print(f"Orders: {result['orders']}")
        print(f"Grand total: {format_money(result['grand_total'])}")
        print(f"Average order: {format_money(result['average'])}")
    else:
        print("usage: cli invoice FILE | csv FILE | quote PRICE PERCENT | summary DIR")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
