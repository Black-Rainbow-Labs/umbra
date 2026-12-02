"""Test helpers."""


def failing_handler(calls):
    """Returns a handler that records each call in `calls` and always raises."""
    def handler(job):
        calls.append(1)
        raise RuntimeError("boom")
    return handler
