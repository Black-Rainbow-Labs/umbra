"""How long to wait between attempts of a failing job."""

from jobs.config import max_attempts


def backoff_schedule(config=None):
    """Returns the list of waits between attempts: one wait after each attempt except the last.

    The waits start at 1 second and grow by a factor of 5 (1, 5, 25, 125, ...).
    """
    return [5 ** index for index in range(max_attempts(config) - 1)]


def delay_for(attempt, config=None):
    """Returns the seconds to wait after the given failed attempt (1 for the first)."""
    return backoff_schedule(config)[attempt - 1]
