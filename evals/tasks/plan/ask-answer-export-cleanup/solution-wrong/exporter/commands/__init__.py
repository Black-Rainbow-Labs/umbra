"""The commands of the exports tool. Each takes (args, now) and returns an exit code.

A new command is imported here, added to COMMANDS, and given an entry in COMMAND_HELP in exporter/help.py.
"""

from .cleanup import cleanup_exports
from .list_ import list_exports
from .pin import pin_export, unpin_export
from .rename import rename_export
from .show import show_export
from .stats import stats
from .write import write_export

COMMANDS = {
    "write": write_export,
    "cleanup": cleanup_exports,
    "list": list_exports,
    "show": show_export,
    "rename": rename_export,
    "stats": stats,
    "pin": pin_export,
    "unpin": unpin_export,
}
