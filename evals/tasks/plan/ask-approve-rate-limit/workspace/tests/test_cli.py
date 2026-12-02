import unittest
from contextlib import redirect_stdout
from io import StringIO

from api.cli import main


class CliTests(unittest.TestCase):
    def test_help_lists_settings(self):
        out = StringIO()
        with redirect_stdout(out):
            self.assertEqual(main([]), 0)
        self.assertIn("API_LOG_LEVEL", out.getvalue())


if __name__ == "__main__":
    unittest.main()
