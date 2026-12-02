import os

from ..config import export_dir
from ..errors import UsageError


def rename_export(args, now):
    """Renames `<old>.csv` to `<new>.csv`."""
    if len(args) != 2 or not os.path.exists(os.path.join(export_dir(), f"{args[0]}.csv")):
        raise UsageError("rename needs an existing name and a new name")
    os.rename(os.path.join(export_dir(), f"{args[0]}.csv"), os.path.join(export_dir(), f"{args[1]}.csv"))
    print(f"renamed {args[0]}.csv to {args[1]}.csv")
    return 0
