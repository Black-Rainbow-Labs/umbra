import unittest

import tmpl


class SharedStateTests(unittest.TestCase):
    def setUp(self):
        tmpl.reset_state()

    def test_filter_registered_through_the_public_function_is_used_by_the_renderer(self):
        tmpl.register_filter("twice", lambda v: str(v) * 2)

        @tmpl.register_filter("thrice")
        def thrice(v):
            return str(v) * 3

        self.assertEqual(tmpl.render_string("{{ 'a' | twice }}{{ 'b' | thrice }}"), "aabbb")
        self.assertIn("twice", tmpl.filter_names())
        self.assertIs(tmpl.get_filter("thrice"), thrice)
        self.assertIs(tmpl.get_filter("upper"), tmpl.filter_upper)

    def test_templates_cache_and_counters(self):
        tmpl.register_template("a", "{{ x }}")
        tmpl.render_template("a", {"x": 1})
        tmpl.render_template("a", {"x": 2})
        self.assertEqual(tmpl.get_stats(), {"parses": 1, "renders": 2, "cache_hits": 1})
        tmpl.register_template("a", "[{{ x }}]")
        self.assertEqual(tmpl.render_template("a", {"x": 3}), "[3]")
        self.assertEqual(tmpl.get_stats(), {"parses": 2, "renders": 3, "cache_hits": 1})
        tmpl.render_string("plain")
        self.assertEqual(tmpl.get_stats()["parses"], 3)

    def test_include_counts_toward_the_same_counters(self):
        tmpl.register_template("inner", "i")
        tmpl.render_string("{% include 'inner' %}{% include 'inner' %}")
        self.assertEqual(tmpl.get_stats(), {"parses": 2, "renders": 1, "cache_hits": 1})

    def test_reset_state_clears_templates_cache_and_counters_but_not_filters(self):
        tmpl.register_template("a", "x")
        tmpl.register_filter("keepme", lambda v: v)
        tmpl.render_template("a")
        tmpl.reset_state()
        self.assertEqual(tmpl.get_stats(), {"parses": 0, "renders": 0, "cache_hits": 0})
        with self.assertRaises(tmpl.TemplateRuntimeError):
            tmpl.render_template("a")
        self.assertIn("keepme", tmpl.filter_names())

    def test_safe_marker_is_one_class(self):
        self.assertIsInstance(tmpl.filter_safe("x"), tmpl.Safe)
        self.assertIsInstance(tmpl.escape_html("<"), tmpl.Safe)
        self.assertEqual(tmpl.escape_html(tmpl.Safe("<")), "<")


    def test_preload_parses_templates_into_the_shared_cache(self):
        tmpl.register_template("a", "{{ x }}")
        tmpl.register_template("bad", "{% if x %}")
        self.assertEqual(tmpl.preload_templates(["a"]), 1)
        self.assertEqual(tmpl.get_stats(), {"parses": 1, "renders": 0, "cache_hits": 0})
        self.assertEqual(tmpl.render_template("a", {"x": 5}), "5")
        self.assertEqual(tmpl.get_stats(), {"parses": 1, "renders": 1, "cache_hits": 1})
        with self.assertRaises(tmpl.TemplateSyntaxError):
            tmpl.preload_templates(["bad"])
        with self.assertRaises(tmpl.TemplateRuntimeError):
            tmpl.preload_templates(["nothing"])


if __name__ == "__main__":
    unittest.main()
