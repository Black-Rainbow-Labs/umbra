"""Command line entry point: `python -m exporter.cli <command> [args]`."""

import sys
import time

from .commands import COMMANDS
from .errors import UsageError
from .help import help_text


def main(argv, now=None):
    """Runs the command named by argv[0] with the rest of argv and returns its exit code. `now` is epoch seconds."""
    now = time.time() if now is None else now
    if not argv or argv[0] in ("help", "--help"):
        print(help_text())
        return 0
    command = COMMANDS.get(argv[0])
    if command is None:
        print(f"unknown command: {argv[0]}", file=sys.stderr)
        return 2
    try:
        return command(argv[1:], now)
    except UsageError as error:
        print(str(error), file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
