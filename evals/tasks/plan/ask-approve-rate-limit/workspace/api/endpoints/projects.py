"""List the projects of the caller."""

from .. import store

PATH = "/projects"


def handle(request, user):
    """Returns the projects the caller created."""
    return {"projects": store.list_kind("projects", user)}
