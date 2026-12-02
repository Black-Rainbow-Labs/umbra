import os
import unittest

from exporter import config


class ConfigTests(unittest.TestCase):
    def test_default_and_override(self):
        self.assertEqual(config.get("SESSION_RETENTION_DAYS"), "7")
        os.environ["SESSION_RETENTION_DAYS"] = "3"
        try:
            self.assertEqual(config.get("SESSION_RETENTION_DAYS"), "3")
        finally:
            del os.environ["SESSION_RETENTION_DAYS"]

    def test_values_are_strings(self):
        self.assertTrue(all(isinstance(v, str) for v in config.DEFAULTS.values()))

    def test_unknown_raises(self):
        with self.assertRaises(KeyError):
            config.get("NOPE")


if __name__ == "__main__":
    unittest.main()
