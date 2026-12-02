import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import support  # noqa: F401
from billing import settings


class SettingsTests(unittest.TestCase):
    def test_currency_symbol(self):
        self.assertEqual(settings.currency_symbol(), "$")

    def test_settings_file_overrides_defaults(self):
        self.assertEqual(settings.load_settings()["currency"], "USD")


if __name__ == "__main__":
    unittest.main()
