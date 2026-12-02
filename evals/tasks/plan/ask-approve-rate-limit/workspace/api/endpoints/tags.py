"""List the tags of the caller."""

from .. import store

PATH = "/tags"


def handle(request, user):
    """Returns the tags the caller created."""
    return {"tags": store.list_kind("tags", user)}
