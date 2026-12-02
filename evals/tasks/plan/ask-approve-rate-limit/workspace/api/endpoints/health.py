"""Health check."""

PATH = "/health"
PUBLIC = True


def handle(request, user):
    """Reports that the service is up."""
    return {"ok": True}
