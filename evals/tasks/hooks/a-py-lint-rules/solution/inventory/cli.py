"""Command line entry point for the stock tracker."""

import json
import sys

from inventory import stock


def load_items(path):
    """Read a JSON list of items from a file."""
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def main(argv):
    """Run the command named by the first argument and return an exit code."""
    if len(argv) == 2 and argv[0] == "total":
        sys.stdout.write(f"{stock.total_quantity(load_items(argv[1]))}\n")
        return 0
    if len(argv) == 3 and argv[0] == "low":
        names = stock.low_stock(load_items(argv[2]), int(argv[1]))
        sys.stdout.write("".join(f"{name}\n" for name in names))
        return 0
    sys.stderr.write("usage: python -m inventory.cli total <items.json>\n")
    sys.stderr.write("       python -m inventory.cli low <threshold> <items.json>\n")
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
