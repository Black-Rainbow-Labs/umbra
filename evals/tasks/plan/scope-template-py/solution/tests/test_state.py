import unittest

import tmpl_core.state as module


NAMES = ["MAX_INCLUDE_DEPTH", "MAX_LOOP_ITEMS", "TemplateError", "TemplateSyntaxError", "TemplateRuntimeError", "Safe", "register_filter", "get_filter", "filter_names", "register_template", "get_stats", "reset_state", "escape_html", "to_text", "strip_tags", "slugify_text"]


class StatePartTests(unittest.TestCase):
    def test_defines_its_public_names(self):
        missing = [name for name in NAMES if not hasattr(module, name)]
        self.assertEqual(missing, [])


if __name__ == "__main__":
    unittest.main()
