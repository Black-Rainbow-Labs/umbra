import unittest

import tmpl_core.evaluator as module


NAMES = ["get_member", "eval_expr", "eval_index", "eval_operator", "truthy", "apply_binary", "apply_compare"]


class EvaluatorPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
