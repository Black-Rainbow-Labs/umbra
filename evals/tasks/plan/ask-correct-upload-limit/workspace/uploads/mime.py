"""Content types by file extension."""

TYPES = {"png": "image/png", "jpg": "image/jpeg", "pdf": "application/pdf", "txt": "text/plain"}


def guess(name):
    """Returns the content type for a file name, or application/octet-stream."""
    return TYPES.get(name.rsplit(".", 1)[-1].lower(), "application/octet-stream")
