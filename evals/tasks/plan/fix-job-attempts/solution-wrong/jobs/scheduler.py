"""Decides what happens to a job after a failed run."""


def requeue(job, config=None):
    """Puts a failed job back to "pending" while it has attempts left, otherwise marks it "dead".

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    """
    if job.get("attempts", 0) >= 5:
        job["state"] = "dead"
    else:
        job["state"] = "pending"
    return job
