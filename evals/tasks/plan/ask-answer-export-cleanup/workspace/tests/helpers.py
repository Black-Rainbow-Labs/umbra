import os
import tempfile
from contextlib import redirect_stdout
from io import StringIO

from exporter.cli import main


def fresh_folder():
    """Points EXPORT_DIR at a new temp folder and returns it."""
    folder = tempfile.mkdtemp()
    os.environ["EXPORT_DIR"] = folder
    return folder


def run(*argv, now=None):
    """Runs the CLI and returns (exit code, stdout)."""
    out = StringIO()
    with redirect_stdout(out):
        code = main(list(argv), now=now)
    return code, out.getvalue()
