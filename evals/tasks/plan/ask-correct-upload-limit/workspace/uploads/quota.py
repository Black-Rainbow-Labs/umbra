"""Per user storage quota."""

from . import config, storage
from .errors import ApiError

MB = 1024 * 1024


def stored_bytes(user):
    """Returns how many bytes the user has stored."""
    return sum(storage.size_of(user, name) for name in storage.list_files(user))


def check_quota(user, files):
    """Raises a 413 quota_exceeded ApiError when storing the files would pass the user's quota."""
    limit = int(config.get("UPLOAD_QUOTA_MB")) * MB
    if stored_bytes(user) + sum(len(item["data"]) for item in files) > limit:
        raise ApiError(413, "quota_exceeded", f"storage quota of {config.get('UPLOAD_QUOTA_MB')} MB reached")
