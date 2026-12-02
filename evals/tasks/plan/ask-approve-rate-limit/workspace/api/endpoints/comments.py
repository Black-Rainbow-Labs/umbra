"""List the comments of the caller."""

from .. import store

PATH = "/comments"


def handle(request, user):
    """Returns the comments the caller created."""
    return {"comments": store.list_kind("comments", user)}
