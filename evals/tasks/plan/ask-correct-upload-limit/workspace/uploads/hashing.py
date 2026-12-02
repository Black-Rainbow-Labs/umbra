"""Content hashes."""

import hashlib


def content_hash(data):
    """Returns the sha256 hex digest of the bytes."""
    return hashlib.sha256(data).hexdigest()
