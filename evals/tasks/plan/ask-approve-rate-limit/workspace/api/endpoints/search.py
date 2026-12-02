"""Search across the records of the caller."""

from .. import store
from ..errors import ApiError

PATH = "/search"


def handle(request, user):
    """Returns records of the caller whose name contains the body's `q`."""
    q = (request.get("body") or {}).get("q")
    if not q:
        raise ApiError(400, "invalid_body", "q is required")
    found = [r for kind in sorted(store.DATA) for r in store.list_kind(kind, user) if q in r.get("name", "")]
    return {"results": found}
