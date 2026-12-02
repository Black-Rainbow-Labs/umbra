"""Command line entry: `status JOB_FILE [--config FILE]`."""

import sys

from jobs import status, store
from jobs.config import load_config


def main(argv):
    """Prints the status line of a job file, using the settings in --config when given; returns the exit code."""
    if len(argv) < 2 or argv[0] != "status":
        print("usage: cli status JOB_FILE [--config FILE]")
        return 2
    config_path = argv[argv.index("--config") + 1] if "--config" in argv else None
    print(status.describe(store.load_job(argv[1]), load_config(config_path)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
