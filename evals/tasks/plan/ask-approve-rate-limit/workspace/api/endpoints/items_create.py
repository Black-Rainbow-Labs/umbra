"""Create one of the items of the caller."""

from .. import store
from ..errors import ApiError

PATH = "/items/create"


def handle(request, user):
    """Creates a record from the request body, which needs a name."""
    name = (request.get("body") or {}).get("name")
    if not name:
        raise ApiError(400, "invalid_body", "name is required")
    return {"items": store.add("items", user, {"name": name})}
