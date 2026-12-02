import unittest

import tmpl_core.render as module


NAMES = ["render_nodes", "render_node", "render_var", "render_if", "loop_info", "render_for", "render_include", "call_macro", "render_call"]


class RenderPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
