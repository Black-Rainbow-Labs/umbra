import unittest

import tmpl_core.cache as module


NAMES = ["parse_source", "compile_template"]


class CachePartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
