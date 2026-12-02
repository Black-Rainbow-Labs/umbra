import unittest

import tmpl_core.parser as module


NAMES = ["parse_tokens", "parse_body", "parse_block", "split_arguments", "parse_if", "parse_for", "parse_macro"]


class ParserPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
