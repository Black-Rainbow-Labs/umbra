"""Runs every job of a queue."""

from jobs import worker


def drain(job_queue, handler, config=None):
    """Runs each pending job of the queue with `handler` until none is pending; returns the finished jobs.

    `config` is a loaded configuration dict (see jobs/config.py) or None.
    """
    finished = []
    job = job_queue.next_pending()
    while job is not None:
        finished.append(worker.run_job(job, handler, config))
        job = job_queue.next_pending()
    return finished
