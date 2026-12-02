"""Errors a command can raise. The entry point prints the message and exits with code 2."""


class UsageError(Exception):
    """A mistake in how a command was used."""
