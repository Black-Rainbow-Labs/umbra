"""A JSON friendly view of a job for other services."""

from jobs import status


def job_view(job, config=None):
    """Returns a dict with the job's name, state, attempts and how many attempts are left."""
    attempts = job.get("attempts", 0)
    return {"name": job["name"], "state": job.get("state", "pending"), "attempts": attempts, "attempts_left": max(0, 3 - attempts), "text": status.describe(job, config)}
