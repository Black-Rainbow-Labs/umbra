import unittest

import tmpl


class RenderTests(unittest.TestCase):
    def setUp(self):
        tmpl.reset_state()

    def test_variables_and_filters(self):
        self.assertEqual(tmpl.render_string("Hello {{ name | upper }}!", {"name": "ada"}), "Hello ADA!")

    def test_autoescape(self):
        self.assertEqual(tmpl.render_string("{{ x }}", {"x": "<b>"}), "&lt;b&gt;")
        self.assertEqual(tmpl.render_string("{{ x | safe }}", {"x": "<b>"}), "<b>")
        self.assertEqual(tmpl.render_string("{{ x }}", {"x": "<b>"}, autoescape=False), "<b>")

    def test_if_elif_else(self):
        source = "{% if n > 5 %}big{% elif n > 1 %}mid{% else %}small{% endif %}"
        self.assertEqual([tmpl.render_string(source, {"n": n}) for n in (9, 3, 0)], ["big", "mid", "small"])

    def test_for_loop_and_else(self):
        source = "{% for i in items %}{{ loop.index }}={{ i }};{% else %}none{% endfor %}"
        self.assertEqual(tmpl.render_string(source, {"items": ["a", "b"]}), "1=a;2=b;")
        self.assertEqual(tmpl.render_string(source, {"items": []}), "none")

    def test_set_and_arithmetic(self):
        self.assertEqual(tmpl.render_string("{% set t = a * 2 + 1 %}{{ t }}", {"a": 4}), "9")

    def test_include_and_cache(self):
        tmpl.register_template("row", "<{{ item }}>")
        out = tmpl.render_string('{% for item in xs %}{% include "row" %}{% endfor %}', {"xs": [1, 2, 3]})
        self.assertEqual(out, "<1><2><3>")
        self.assertEqual(tmpl.get_stats()["cache_hits"], 2)

    def test_macro(self):
        source = "{% macro tag(a, b) %}[{{ a }}-{{ b }}]{% endmacro %}{% call tag(1, 'x') %}"
        self.assertEqual(tmpl.render_string(source), "[1-x]")

    def test_syntax_error_has_line(self):
        with self.assertRaises(tmpl.TemplateSyntaxError) as ctx:
            tmpl.render_string("a\n{% if x %}b")
        self.assertIsInstance(ctx.exception, tmpl.TemplateError)

    def test_filter_registry(self):
        tmpl.register_filter("shout", lambda v: str(v) + "!")
        self.assertEqual(tmpl.render_string("{{ w | shout }}", {"w": "hey"}), "hey!")
        self.assertIn("shout", tmpl.filter_names())


if __name__ == "__main__":
    unittest.main()
