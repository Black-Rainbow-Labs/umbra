"""Errors the handlers raise. The server turns them into responses."""


class ApiError(Exception):
    """An error with an HTTP status, a machine readable code, a message and optional headers."""

    def __init__(self, status, code, message, headers=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.headers = dict(headers or {})
