"""Human readable job status."""

from jobs.config import max_attempts


def describe(job, config=None):
    """Returns a line such as `report-7: pending (attempt 2 of 5)`."""
    return f"{job['name']}: {job.get('state', 'pending')} (attempt {job.get('attempts', 0)} of {max_attempts(config)})"
