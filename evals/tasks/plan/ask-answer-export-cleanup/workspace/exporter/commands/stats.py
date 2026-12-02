import os

from ..config import export_dir


def stats(args, now):
    """Prints `exports N, bytes B` for the .csv files directly in the exports folder."""
    folder = export_dir()
    names = [n for n in sorted(os.listdir(folder)) if n.endswith(".csv")] if os.path.isdir(folder) else []
    print(f"exports {len(names)}, bytes {sum(os.path.getsize(os.path.join(folder, n)) for n in names)}")
    return 0
