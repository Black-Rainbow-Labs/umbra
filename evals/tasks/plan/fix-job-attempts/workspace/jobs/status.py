"""Human readable job status."""


def describe(job, config=None):
    """Returns a line such as `report-7: pending (attempt 2 of 3)`."""
    return f"{job['name']}: {job.get('state', 'pending')} (attempt {job.get('attempts', 0)} of 3)"
