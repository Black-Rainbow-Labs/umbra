import unittest

import tmpl_core.grammar as module


NAMES = ["parse_expression", "parse_pipe", "parse_or", "parse_and", "parse_not", "parse_compare", "parse_sum", "parse_product", "parse_unary", "parse_postfix", "parse_name_or_macro", "parse_primary"]


class GrammarPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
