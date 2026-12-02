import os
import re
import unittest

from uploads import config

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(name):
    with open(os.path.join(ROOT, "docs", name), encoding="utf-8") as handle:
        return handle.read()


class SettingsDocsTests(unittest.TestCase):
    def test_every_setting_has_a_settings_row(self):
        for name, default in config.DEFAULTS.items():
            self.assertRegex(read("SETTINGS.md"), rf"(?m)^[|]\s*{name}\s*[|]\s*{re.escape(default)}\s*[|]", msg=name)

    def test_every_limit_has_a_limits_row(self):
        for name in config.DEFAULTS:
            if name.endswith("_MB"):
                self.assertRegex(read("LIMITS.md"), rf"(?m)^[|][^|]*[|]\s*{name}\s*[|]", msg=name)

    def test_limits_table_has_no_row_for_an_unknown_setting(self):
        for setting in re.findall(r"(?m)^[|][^|]*[|]\s*(\w+)\s*[|]", read("LIMITS.md")):
            if setting not in ("setting",):
                self.assertIn(setting, config.DEFAULTS)


if __name__ == "__main__":
    unittest.main()
