import os
import unittest

from api import config


class ConfigTests(unittest.TestCase):
    def test_default_and_override(self):
        self.assertEqual(config.get("API_LOG_LEVEL"), "info")
        os.environ["API_LOG_LEVEL"] = "debug"
        try:
            self.assertEqual(config.get("API_LOG_LEVEL"), "debug")
        finally:
            del os.environ["API_LOG_LEVEL"]


if __name__ == "__main__":
    unittest.main()
