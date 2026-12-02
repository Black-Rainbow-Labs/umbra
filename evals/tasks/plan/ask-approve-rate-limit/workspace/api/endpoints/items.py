"""List the items of the caller."""

from .. import store

PATH = "/items"


def handle(request, user):
    """Returns the items the caller created."""
    return {"items": store.list_kind("items", user)}
