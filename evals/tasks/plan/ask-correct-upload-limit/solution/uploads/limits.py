"""Size limit for uploads."""

from . import config
from .errors import ApiError

MB = 1024 * 1024


def check_total_size(files):
    """Raises a 413 too_large ApiError when the files of one request add up to more than UPLOAD_MAX_MB."""
    limit = config.get("UPLOAD_MAX_MB")
    if sum(len(item["data"]) for item in files) > int(limit) * MB:
        raise ApiError(413, "too_large", f"upload is larger than {limit} MB")
