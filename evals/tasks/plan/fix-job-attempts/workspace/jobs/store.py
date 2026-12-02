"""Reads and writes job files."""

import json


def load_job(path):
    """Returns the job dict stored in a JSON job file."""
    with open(path, encoding="utf8") as handle:
        return json.load(handle)


def save_job(path, job):
    """Writes a job dict to a JSON job file."""
    with open(path, "w", encoding="utf8", newline="\n") as handle:
        json.dump(job, handle, indent=2)
        handle.write("\n")
