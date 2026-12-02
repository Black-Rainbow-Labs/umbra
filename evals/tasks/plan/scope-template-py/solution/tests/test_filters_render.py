import unittest

import tmpl_core.filters_render as module


NAMES = ["filter_render"]


class Filters_renderPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
