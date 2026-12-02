import unittest

import tmpl_core.filters_text2 as module


NAMES = ["filter_replace", "filter_truncate", "filter_wordcount", "filter_center", "filter_ljust", "filter_rjust", "filter_indent", "filter_escape", "filter_safe", "filter_striptags", "filter_urlencode", "filter_slugify"]


class Filters_text2PartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
