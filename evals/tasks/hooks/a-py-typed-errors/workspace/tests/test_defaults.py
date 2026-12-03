import unittest

from settings.defaults import DEFAULTS, describe_defaults


class DefaultsTest(unittest.TestCase):
    def test_describe_is_sorted(self):
        lines = describe_defaults()
        self.assertEqual(lines, sorted(lines))
        self.assertEqual(len(lines), len(DEFAULTS))


if __name__ == "__main__":
    unittest.main()
