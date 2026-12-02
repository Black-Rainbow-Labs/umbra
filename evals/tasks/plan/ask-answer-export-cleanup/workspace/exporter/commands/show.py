import os

from ..config import export_dir
from ..errors import UsageError


def show_export(args, now):
    """Prints the text of `<name>.csv`."""
    path = os.path.join(export_dir(), f"{args[0] if args else ''}.csv")
    if not args or not os.path.exists(path):
        raise UsageError("show needs the name of an existing export")
    with open(path, encoding="utf-8") as handle:
        print(handle.read(), end="")
    return 0
