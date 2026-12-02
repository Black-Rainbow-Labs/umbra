import os
import re
import unittest

from api import config

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class SettingsDocsTests(unittest.TestCase):
    def test_settings_docs_every_default_has_a_row(self):
        with open(os.path.join(ROOT, "docs", "SETTINGS.md"), encoding="utf-8") as handle:
            text = handle.read()
        for name, default in config.DEFAULTS.items():
            self.assertRegex(text, rf"(?m)^[|]\s*{name}\s*[|]\s*{re.escape(default)}\s*[|]", msg=name)

    def test_settings_docs_defaults_are_strings(self):
        self.assertTrue(all(isinstance(v, str) for v in config.DEFAULTS.values()))

    def test_settings_docs_names_start_with_api(self):
        self.assertTrue(all(name.startswith("API_") for name in config.DEFAULTS))


if __name__ == "__main__":
    unittest.main()
