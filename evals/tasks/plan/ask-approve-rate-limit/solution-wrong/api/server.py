"""Request entry point."""

import time

from . import ratelimit, usage
from .auth import authenticate, role_of
from .endpoints import PUBLIC, ROUTES
from .errors import ApiError


def handle(request, now=None):
    """Handles one request dict and returns {"status", "body", "headers"}. `now` is the time in seconds."""
    now = time.time() if now is None else now
    try:
        route = ROUTES.get(request["path"])
        if route is None:
            raise ApiError(404, "not_found", "no such route")
        user = None if request["path"] in PUBLIC else authenticate(request)
        if user is not None:
            usage.record(request, now)
        if user is not None and role_of(user) != "admin":
            ratelimit.check_and_record(request["api_key"], now)
        return {"status": 200, "body": route(request, user), "headers": {}}
    except ApiError as error:
        body = {"error": {"code": error.code, "message": error.message}}
        return {"status": error.status, "body": body, "headers": error.headers}
