import unittest

import tmpl_core.filters_misc as module


NAMES = ["filter_json", "filter_batch", "filter_pluralize", "filter_yesno", "filter_filesize", "filter_ordinal", "filter_split", "filter_keys", "filter_values"]


class Filters_miscPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
