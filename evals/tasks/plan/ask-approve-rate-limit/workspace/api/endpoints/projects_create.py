"""Create one of the projects of the caller."""

from .. import store
from ..errors import ApiError

PATH = "/projects/create"


def handle(request, user):
    """Creates a record from the request body, which needs a name."""
    name = (request.get("body") or {}).get("name")
    if not name:
        raise ApiError(400, "invalid_body", "name is required")
    return {"projects": store.add("projects", user, {"name": name})}
