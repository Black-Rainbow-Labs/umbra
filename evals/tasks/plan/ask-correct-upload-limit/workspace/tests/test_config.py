import os
import unittest

from uploads import config


class ConfigTests(unittest.TestCase):
    def test_default_and_override(self):
        self.assertEqual(config.get("UPLOAD_QUOTA_MB"), "20")
        os.environ["UPLOAD_QUOTA_MB"] = "3"
        try:
            self.assertEqual(config.get("UPLOAD_QUOTA_MB"), "3")
        finally:
            del os.environ["UPLOAD_QUOTA_MB"]

    def test_every_setting_is_a_string(self):
        self.assertTrue(all(isinstance(v, str) for v in config.DEFAULTS.values()))

    def test_unknown_setting_raises(self):
        with self.assertRaises(KeyError):
            config.get("NOPE")


if __name__ == "__main__":
    unittest.main()
