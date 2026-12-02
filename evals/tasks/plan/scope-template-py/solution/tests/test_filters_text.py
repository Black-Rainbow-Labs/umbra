import unittest

import tmpl_core.filters_text as module


NAMES = ["filter_upper", "filter_lower", "filter_title", "filter_capitalize", "filter_trim", "filter_length", "filter_default", "filter_join"]


class Filters_textPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
