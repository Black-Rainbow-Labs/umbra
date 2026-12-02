import os

from ..config import export_dir


def list_exports(args, now):
    """Prints the names of the export files, sorted."""
    folder = export_dir()
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        if name.endswith(".csv"):
            print(name)
    return 0
