"""How long to wait between attempts of a failing job."""

BACKOFF = [1, 5]


def delay_for(attempt):
    """Returns the seconds to wait after the given failed attempt (1 for the first)."""
    return BACKOFF[attempt - 1]


def backoff_schedule(config=None):
    """Returns the list of waits between attempts: one wait after each attempt except the last."""
    return list(BACKOFF)
