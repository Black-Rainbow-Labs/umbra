"""Counters for monitoring."""

from .. import store

PATH = "/metrics"
PUBLIC = True


def handle(request, user):
    """Returns how many records of each kind are stored."""
    return {kind: len(records) for kind, records in sorted(store.DATA.items())}
