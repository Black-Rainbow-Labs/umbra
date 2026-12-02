from ..errors import UsageError
from ..pins import read_pins, write_pins


def pin_export(args, now):
    """Adds `<name>.csv` to the pinned names."""
    if not args:
        raise UsageError("pin needs a name")
    write_pins(read_pins() | {f"{args[0]}.csv"})
    print(f"pinned {args[0]}.csv")
    return 0


def unpin_export(args, now):
    """Removes `<name>.csv` from the pinned names."""
    if not args:
        raise UsageError("unpin needs a name")
    write_pins(read_pins() - {f"{args[0]}.csv"})
    print(f"unpinned {args[0]}.csv")
    return 0
