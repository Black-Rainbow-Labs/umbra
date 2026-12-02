"""Decides what happens to a job after a failed run."""

from jobs.config import max_attempts


def requeue(job, config=None):
    """Puts a failed job back to "pending" while it has attempts left, otherwise marks it "dead".

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    """
    job["state"] = "dead" if job.get("attempts", 0) >= max_attempts(config) else "pending"
    return job
