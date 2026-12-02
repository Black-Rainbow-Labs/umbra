"""Command line entry: `report LEDGER_FILE` prints the statement."""

import sys

from ledger import reader, report


def main(argv):
    """Prints the statement of a ledger file; returns the exit code."""
    if len(argv) != 2 or argv[0] != "report":
        print("usage: cli report LEDGER_FILE")
        return 2
    print(report.statement(reader.read_ledger(argv[1])))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
