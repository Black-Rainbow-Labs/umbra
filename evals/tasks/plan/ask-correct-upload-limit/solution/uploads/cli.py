"""Command line help for the upload service."""

import sys

HELP = """usage: python -m uploads.cli [--help]

Settings (environment variables):
  UPLOAD_MAX_MB              most megabytes one request may hold in total (default 5)
  UPLOAD_QUOTA_MB            most megabytes one user may have stored (default 20)
  UPLOAD_ALLOWED_EXTENSIONS  comma separated file extensions (default png,jpg,pdf,txt)
"""


def main(argv):
    """Prints the help text and returns the exit code."""
    print(HELP)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
