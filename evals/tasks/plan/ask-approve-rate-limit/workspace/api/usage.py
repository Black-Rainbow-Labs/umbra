"""Usage log: the time of every authenticated request, kept for each api key in `store.STATE["usage"]`."""

from . import store


def record(request, now):
    """Appends the time of an authenticated request to the log of the api key the request carries."""
    key = request["api_key"]
    store.STATE.setdefault("usage", {}).setdefault(key, []).append(now)


def counts_by_key():
    """Returns how many requests each api key has made, sorted by key."""
    return {key: len(times) for key, times in sorted(store.STATE.get("usage", {}).items())}
