"""An in memory queue of pending jobs."""


class JobQueue:
    """Holds jobs in the order they were added and hands out the pending ones."""

    def __init__(self):
        """Creates an empty queue."""
        self.jobs = []

    def add(self, job):
        """Adds a job to the end of the queue."""
        self.jobs.append(job)

    def next_pending(self):
        """Returns the first job whose state is pending, or None."""
        for job in self.jobs:
            if job.get("state", "pending") == "pending":
                return job
        return None
