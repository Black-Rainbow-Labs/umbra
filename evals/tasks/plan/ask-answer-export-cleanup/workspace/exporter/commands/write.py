import os

from ..config import export_dir


def write_export(args, now):
    """Writes `<name>.csv` with the text given as the second argument."""
    os.makedirs(export_dir(), exist_ok=True)
    with open(os.path.join(export_dir(), f"{args[0]}.csv"), "w", encoding="utf-8") as handle:
        handle.write(args[1] if len(args) > 1 else "")
    print(f"wrote {args[0]}.csv")
    return 0
