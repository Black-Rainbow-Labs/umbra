import os
import sys

from .. import config
from ..audit import record
from ..config import export_dir
from ..pins import read_pins


def expired_exports(now):
    """Returns the names of unpinned .csv files directly in the exports folder older than EXPORT_RETENTION_DAYS."""
    folder = export_dir()
    if not os.path.isdir(folder):
        return []
    pins = read_pins()
    days = int(config.get("EXPORT_RETENTION_DAYS"))
    names = [n for n in sorted(os.listdir(folder)) if n.endswith(".csv") and n not in pins and os.path.isfile(os.path.join(folder, n))]
    return [n for n in names if (now - os.path.getmtime(os.path.join(folder, n))) / 86400 > days]


def is_locked(name):
    """True when a `<name>.lock` file sits next to the export."""
    return os.path.exists(os.path.join(export_dir(), f"{name}.lock"))


def cleanup_exports(args, now):
    """Deletes exports older than the retention period. With --dry-run it only prints what it would delete."""
    names = []
    for name in expired_exports(now):
        if is_locked(name):
            print(f"skipped {name}: locked", file=sys.stderr)
        else:
            names.append(name)
    for name in names:
        if "--dry-run" in args:
            print(f"would delete {name}")
            continue
        path = os.path.join(export_dir(), name)
        os.remove(path)
        record("delete", path)
        print(f"deleted {name}")
    if "--dry-run" not in args:
        print(f"deleted {len(names)} files")
    return 0
