import unittest

from exporter.commands import COMMANDS
from exporter.config import DEFAULTS
from exporter.help import COMMAND_HELP, help_text


class HelpTests(unittest.TestCase):
    def test_every_command_has_help(self):
        for name in COMMANDS:
            self.assertIn(name, COMMAND_HELP)

    def test_every_setting_is_in_the_help_text(self):
        for name in DEFAULTS:
            self.assertIn(name, help_text())

    def test_every_help_entry_names_a_command(self):
        for name in COMMAND_HELP:
            self.assertTrue(name in COMMANDS or name == "help", name)


if __name__ == "__main__":
    unittest.main()
