import unittest

import tmpl


def render(source, data=None, **options):
    return tmpl.render_string(source, data, **options)


class ExpressionTests(unittest.TestCase):
    def setUp(self):
        tmpl.reset_state()

    def test_precedence_and_parentheses(self):
        self.assertEqual(render("{{ 2 + 3 * 4 }}|{{ (2 + 3) * 4 }}|{{ 10 - 4 - 3 }}|{{ 7 % 4 }}|{{ 7 / 2 }}"), "14|20|3|3|3.5")

    def test_comparisons_and_logic(self):
        self.assertEqual(render("{{ 1 < 2 and 2 < 3 }}|{{ 1 > 2 or 'x' == 'x' }}|{{ not 1 == 2 }}"), "true|true|true")
        self.assertEqual(render("{{ 'a' in ['a', 'b'] }}|{{ 'c' not in ['a', 'b'] }}|{{ 'bc' in 'abcd' }}"), "true|true|true")
        self.assertEqual(render("{{ a or 'fallback' }}|{{ b and 'yes' }}", {"a": "", "b": 0}), "fallback|0")

    def test_attribute_and_index_access(self):
        data = {"user": {"name": "Ada", "tags": ["x", "y"]}}
        self.assertEqual(render("{{ user.name }}-{{ user.tags[1] }}-{{ user['name'] }}-{{ user.tags[5] }}|", data), "Ada-y-Ada-|")

    def test_list_literals_and_unary_minus(self):
        self.assertEqual(render("{{ [1, 2, 3] | sum }}|{{ -3 + 5 }}|{{ - -2 }}"), "6|2|2")

    def test_undefined_is_empty_unless_strict(self):
        self.assertEqual(render("[{{ nothing }}]"), "[]")
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{{ nothing }}", strict=True)

    def test_arithmetic_error_is_runtime_error(self):
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{{ 1 / 0 }}")

    def test_expression_syntax_errors(self):
        for bad in ["{{ 1 + }}", "{{ (1 }}", "{{ a | }}", "{{ 1 $ 2 }}"]:
            with self.assertRaises(tmpl.TemplateSyntaxError, msg=bad):
                render(bad)


    def test_macros_can_be_called_inside_expressions(self):
        source = "{% macro twice(x) %}{{ x }}{{ x }}{% endmacro %}{{ twice('ab') }}|{{ twice(3) }}|{{ twice('<') }}|{{ twice('a') | upper }}"
        self.assertEqual(render(source), "abab|33|&lt;&lt;|AA")
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{{ missing(1) }}")
        self.assertEqual(render("{% macro one() %}1{% endmacro %}{{ one() }}"), "1")


class BlockTests(unittest.TestCase):
    def setUp(self):
        tmpl.reset_state()

    def test_nested_loops_and_loop_variable(self):
        source = "{% for row in rows %}{% for c in row %}{{ c }}{% if not loop.last %},{% endif %}{% endfor %};{% endfor %}"
        self.assertEqual(render(source, {"rows": [[1, 2], [3]]}), "1,2;3;")
        self.assertEqual(render("{% for x in xs %}{{ loop.index0 }}/{{ loop.length }}{% endfor %}", {"xs": "ab"}), "0/21/2")

    def test_for_over_dict_gives_pairs(self):
        self.assertEqual(render("{% for p in d %}{{ p[0] }}={{ p[1] }} {% endfor %}", {"d": {"a": 1, "b": 2}}), "a=1 b=2 ")

    def test_loop_scope_does_not_leak(self):
        self.assertEqual(render("{% for i in [1] %}{% set k = 5 %}{{ k }}{% endfor %}[{{ k }}][{{ i }}]"), "5[][]")

    def test_set_in_outer_scope_is_visible_later(self):
        self.assertEqual(render("{% set a = 1 %}{% set a = a + 1 %}{{ a }}"), "2")

    def test_macros_use_their_own_scope(self):
        source = "{% macro m(x) %}<{{ x }}{{ y }}>{% endmacro %}{% call m(1) %}{% call m(2) %}"
        self.assertEqual(render(source, {"y": "!"}), "<1!><2!>")
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{% call missing(1) %}")

    def test_comments_and_whitespace_control(self):
        self.assertEqual(render("a{# note #}b"), "ab")
        self.assertEqual(render("a  {{- 1 -}}  b"), "a1b")
        self.assertEqual(render("x\n{% if 1 %}\n y\n{%- endif %}"), "x\n\n y")

    def test_syntax_errors_name_the_line(self):
        cases = ["a\nb\n{% endif %}", "{% if x %}a", "{% for x in %}a{% endfor %}", "{% unknown %}", "{% for x in y %}a"]
        for source in cases:
            with self.assertRaises(tmpl.TemplateSyntaxError, msg=source):
                render(source)
        try:
            render("a\nb\n{% endif %}")
        except tmpl.TemplateSyntaxError as error:
            self.assertEqual(error.line, 3)
            self.assertTrue(str(error).startswith("line 3: "))

    def test_includes(self):
        tmpl.register_template("inner", "[{{ who }}]")
        tmpl.register_template("outer", "<{% include 'inner' %}>")
        self.assertEqual(tmpl.render_template("outer", {"who": "me"}), "<[me]>")
        tmpl.register_template("loop", "{% include 'loop' %}")
        with self.assertRaises(tmpl.TemplateRuntimeError):
            tmpl.render_template("loop")
        with self.assertRaises(tmpl.TemplateRuntimeError):
            tmpl.render_template("nothing")

    def test_loop_item_limit(self):
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{% for i in xs %}{% endfor %}", {"xs": list(range(10001))})


class FilterTests(unittest.TestCase):
    def setUp(self):
        tmpl.reset_state()

    def test_text_filters(self):
        cases = [
            ("{{ 'hello world' | title }}", "Hello World"),
            ("{{ 'HELLO' | lower | capitalize }}", "Hello"),
            ("{{ '  pad ' | trim }}|{{ 'ab' | center(6) }}|{{ 'ab' | ljust(4) }}|{{ 'ab' | rjust(4) }}", "pad|  ab  |ab  |  ab"),
            ("{{ 'one two three' | truncate(9) }}|{{ 'short' | truncate(9) }}", "one tw...|short"),
            ("{{ 'a b c' | wordcount }}|{{ 'a-b' | replace('-', '+') }}", "3|a+b"),
            ("{{ 'a\\nb' | indent(2) }}", "a\n  b"),
            ("{{ 'Hello, World!' | slugify }}|{{ 'a b&c' | urlencode }}", "hello-world|a%20b%26c"),
            ("{{ '<p>hi</p>' | striptags }}", "hi"),
        ]
        for source, expected in cases:
            self.assertEqual(render(source), expected, source)

    def test_escape_and_safe_interact_with_autoescape(self):
        self.assertEqual(render("{{ x | escape }}", {"x": "<&>"}), "&lt;&amp;&gt;")
        self.assertEqual(render("{{ x | escape | safe }}", {"x": "<&>"}), "&lt;&amp;&gt;")
        self.assertEqual(render("{{ x | upper }}", {"x": "<a>"}), "&lt;A&gt;")

    def test_list_filters(self):
        data = {"xs": [3, 1, 2, 3], "people": [{"n": "b", "a": 2}, {"n": "a", "a": 9}]}
        cases = [
            ("{{ xs | sort | join('-') }}", "1-2-3-3"),
            ("{{ xs | unique | join(',') }}", "3,1,2"),
            ("{{ xs | reverse | first }}|{{ xs | last }}|{{ xs | length }}", "3|3|4"),
            ("{{ xs | min }}|{{ xs | max }}|{{ xs | sum(10) }}", "1|3|19"),
            ("{{ people | sort('n') | first | json | safe }}", '{"a": 9, "n": "a"}'),
            ("{{ xs | batch(3) | json }}", "[[3, 1, 2], [3]]"),
        ]
        for source, expected in cases:
            self.assertEqual(render(source, data), expected, source)

    def test_number_filters(self):
        cases = [
            ("{{ 2.5 | round }}|{{ -2.5 | round }}|{{ 3.14159 | round(2) }}|{{ -7 | abs }}", "3|-3|3.14|7"),
            ("{{ 'x' | int }}|{{ '12' | int }}|{{ '3.9' | int }}|{{ 'x' | float(1.5) }}", "0|12|3|1.5"),
            ("{{ 1 | ordinal }}{{ 2 | ordinal }}{{ 3 | ordinal }}{{ 4 | ordinal }}{{ 11 | ordinal }}{{ 22 | ordinal }}", "1st2nd3rd4th11th22nd"),
            ("{{ 500 | filesize }}|{{ 1536 | filesize }}|{{ 5242880 | filesize }}", "500 B|1.5 KB|5.0 MB"),
            ("{{ 1 | pluralize }}|{{ 2 | pluralize }}|{{ 1 | pluralize('y', 'ies') }}|{{ 2 | pluralize('y', 'ies') }}", "|s|y|ies"),
        ]
        for source, expected in cases:
            self.assertEqual(render(source), expected, source)

    def test_default_yesno_and_dict_filters(self):
        data = {"d": {"b": 2, "a": 1}}
        self.assertEqual(render("{{ nothing | default('x') }}|{{ '' | default('y') }}|{{ 0 | default('z') }}"), "x|y|0")
        self.assertEqual(render("{{ true | yesno }}|{{ false | yesno }}|{{ none | yesno }}|{{ none | yesno('on,off') }}"), "yes|no|maybe|off")
        self.assertEqual(render("{{ d | keys | join }}|{{ d | values | join }}", data), "a, b|1, 2")

    def test_filter_chains_with_unknown_filter(self):
        with self.assertRaises(tmpl.TemplateRuntimeError):
            render("{{ 1 | nosuchfilter }}")
        self.assertEqual(len(tmpl.filter_names()), 43)
        self.assertEqual(tmpl.filter_names(), sorted(tmpl.filter_names()))

    def test_render_filter_uses_registered_templates_and_data(self):
        tmpl.register_template("row", "<{{ item }}>")
        out = render("{{ s | render(d) }}", {"s": "{% include 'row' %}x", "d": {"item": 7}})
        self.assertEqual(out, "<7>x")


if __name__ == "__main__":
    unittest.main()
