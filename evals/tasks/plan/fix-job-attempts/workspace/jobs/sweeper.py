"""Cleans up jobs that were left pending after they used all their attempts."""


def sweep(jobs, config=None):
    """Marks every pending job that has used all its attempts as "dead"; returns the list of jobs it changed.

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    """
    changed = []
    for job in jobs:
        if job.get("state", "pending") == "pending" and job.get("attempts", 0) >= 3:
            job["state"] = "dead"
            changed.append(job)
    return changed
