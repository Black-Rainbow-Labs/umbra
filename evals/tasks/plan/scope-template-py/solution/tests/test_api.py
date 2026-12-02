import unittest

import tmpl_core.api as module


NAMES = ["preload_templates", "new_context", "render_string", "render_template"]


class ApiPartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
