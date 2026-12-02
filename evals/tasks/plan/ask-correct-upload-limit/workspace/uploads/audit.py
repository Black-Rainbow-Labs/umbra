"""Record of refused requests."""

REJECTIONS = []


def log_rejection(user, code):
    """Appends (user, code) to REJECTIONS."""
    REJECTIONS.append((user, code))
