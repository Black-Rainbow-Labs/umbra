import unittest
from contextlib import redirect_stdout
from io import StringIO

from uploads import config
from uploads.cli import main


class CliTests(unittest.TestCase):
    def test_help_lists_every_setting(self):
        out = StringIO()
        with redirect_stdout(out):
            self.assertEqual(main([]), 0)
        for name in config.DEFAULTS:
            self.assertIn(name, out.getvalue())

    def test_exit_code(self):
        with redirect_stdout(StringIO()):
            self.assertEqual(main(["--help"]), 0)

    def test_usage_line(self):
        out = StringIO()
        with redirect_stdout(out):
            main([])
        self.assertIn("usage:", out.getvalue())


if __name__ == "__main__":
    unittest.main()
