import unittest

import tmpl_core.exprtokens as module


NAMES = ["lex_expr", "ExprParser"]


class ExprtokensPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
