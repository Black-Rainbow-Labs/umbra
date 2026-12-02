import unittest

import tmpl_core.filters_num as module


NAMES = ["filter_abs", "filter_round", "filter_int", "filter_float", "filter_string"]


class Filters_numPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
