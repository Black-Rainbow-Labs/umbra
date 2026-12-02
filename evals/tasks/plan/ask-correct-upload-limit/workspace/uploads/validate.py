"""Checks on file names."""

from . import config
from .errors import ApiError


def validate_name(name):
    """Raises a 400 invalid_name ApiError unless the name is a plain file name with an allowed extension."""
    if not name or "/" in name or "\\" in name or name.startswith("."):
        raise ApiError(400, "invalid_name", f"bad file name: {name!r}")
    allowed = config.get("UPLOAD_ALLOWED_EXTENSIONS").split(",")
    if name.rsplit(".", 1)[-1].lower() not in allowed:
        raise ApiError(400, "invalid_name", f"extension not allowed: {name!r}")
