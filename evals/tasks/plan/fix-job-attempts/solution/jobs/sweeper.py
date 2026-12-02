"""Cleans up jobs that were left pending after they used all their attempts."""

from jobs.config import max_attempts


def sweep(jobs, config=None):
    """Marks every pending job that has used all its attempts as "dead"; returns the list of jobs it changed.

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    """
    limit = max_attempts(config)
    changed = []
    for job in jobs:
        if job.get("state", "pending") == "pending" and job.get("attempts", 0) >= limit:
            job["state"] = "dead"
            changed.append(job)
    return changed
