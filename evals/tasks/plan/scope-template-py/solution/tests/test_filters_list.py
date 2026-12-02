import unittest

import tmpl_core.filters_list as module


NAMES = ["filter_first", "filter_last", "filter_reverse", "filter_sort", "filter_unique", "filter_sum", "filter_min", "filter_max"]


class Filters_listPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
