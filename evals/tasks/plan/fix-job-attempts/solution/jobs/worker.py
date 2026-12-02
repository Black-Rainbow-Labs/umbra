"""Runs one job with its handler, retrying failures."""

from jobs.config import max_attempts


def run_job(job, handler, config=None):
    """Calls handler(job) until it succeeds or the attempt limit is reached; returns the job.

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    The job's `attempts` counts every call, and its `state` ends as "done" or "dead".
    """
    limit = max_attempts(config)
    job.setdefault("attempts", 0)
    while job["attempts"] < limit:
        job["attempts"] += 1
        try:
            handler(job)
        except Exception as error:
            job["error"] = str(error)
            continue
        job["state"] = "done"
        return job
    job["state"] = "dead"
    return job
