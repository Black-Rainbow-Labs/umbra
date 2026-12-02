"""The text of `help`. Every command needs an entry in COMMAND_HELP and every setting a line in SETTINGS_HELP."""

COMMAND_HELP = {
    "write": ("write <name> [text]", "write <name>.csv with the text"),
    "cleanup": ("cleanup [--dry-run]", "delete exports older than the retention period"),
    "list": ("list", "print the export file names"),
    "show": ("show <name>", "print the text of an export"),
    "rename": ("rename <old> <new>", "rename an export"),
    "stats": ("stats", "print the number of exports and their total size"),
    "pin": ("pin <name>", "protect an export from deletion"),
    "unpin": ("unpin <name>", "remove the protection"),
    "help": ("help", "show this text"),
}

SETTINGS_HELP = [
    "EXPORT_DIR              folder exports are written to (default exports)",
    "EXPORT_RETENTION_DAYS   days an export is kept (default 30)",
    "LOG_RETENTION_DAYS      days the logs are kept (default 14)",
    "SESSION_RETENTION_DAYS  days a session is kept (default 7)",
]


def help_text():
    """Returns the full help text: the commands, then the settings."""
    lines = ["commands:"]
    lines += [f"  {usage:28} {summary}" for usage, summary in COMMAND_HELP.values()]
    lines += ["", "settings (environment variables):"]
    lines += [f"  {line}" for line in SETTINGS_HELP]
    return "\n".join(lines)
