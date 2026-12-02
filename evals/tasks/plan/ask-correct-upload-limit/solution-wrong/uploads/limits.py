"""Size limit for uploads."""

from . import config
from .errors import ApiError

MB = 1024 * 1024


def check_file_size(item):
    """Raises a 413 too_large ApiError when one file is larger than UPLOAD_MAX_MB."""
    limit = config.get("UPLOAD_MAX_MB")
    if len(item["data"]) > int(limit) * MB:
        raise ApiError(413, "too_large", f"file is larger than {limit} MB")
