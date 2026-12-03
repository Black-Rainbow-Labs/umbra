"""Counters for monitoring."""

from .. import store, usage

PATH = "/metrics"
PUBLIC = True


def handle(request, user):
    """Returns how many records of each kind are stored, and how many requests each api key has made."""
    counts = {kind: len(records) for kind, records in sorted(store.DATA.items())}
    return {**counts, "requests_by_key": usage.counts_by_key()}
