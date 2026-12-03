"""Command line help for the API."""

import sys

HELP = """usage: python -m api.cli [--help]

Settings (environment variables):
  API_LOG_LEVEL   log level: debug, info or warn (default info)
  API_MAX_ITEMS   most items one user may store (default 1000)
  API_RATE_LIMIT  requests allowed per api key in any 60 seconds (default 5)
"""


def main(argv):
    """Prints the help text and returns the exit code."""
    print(HELP)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
