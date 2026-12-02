"""A small text template engine: variables, filters, if, for, set, include and macros."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse

# ----------------------------------------------------------------------------
# Shared state: filter registry, named templates, parse cache, counters
# ----------------------------------------------------------------------------

_FILTERS = {}
_TEMPLATES = {}
_CACHE = {}
_STATS = {"parses": 0, "renders": 0, "cache_hits": 0}
MAX_INCLUDE_DEPTH = 8
MAX_LOOP_ITEMS = 10000


class TemplateError(Exception):
    """Base class of every error the engine raises; carries the template line when known."""

    def __init__(self, message, line=None):
        super().__init__(message if line is None else "line %d: %s" % (line, message))
        self.line = line


class TemplateSyntaxError(TemplateError):
    """Raised when a template or an expression cannot be parsed."""


class TemplateRuntimeError(TemplateError):
    """Raised when a template fails while it is being rendered."""


class Safe(str):
    """A string that is already escaped and must not be escaped again."""


def register_filter(name, function=None):
    """Registers a filter by name; used directly or as a decorator `@register_filter("name")`."""
    def add(fn):
        _FILTERS[name] = fn
        return fn
    return add if function is None else add(function)


def get_filter(name):
    """Returns the filter registered under the name."""
    if name not in _FILTERS:
        raise TemplateRuntimeError("unknown filter: " + name)
    return _FILTERS[name]


def filter_names():
    """Returns the sorted names of all registered filters."""
    return sorted(_FILTERS)


def register_template(name, source):
    """Stores a template source under a name so that `include` can find it."""
    _TEMPLATES[name] = source
    for key in [k for k in _CACHE if k == name]:
        del _CACHE[key]


def get_stats():
    """Returns a copy of the parse, render and cache hit counters."""
    return dict(_STATS)


def reset_state():
    """Clears templates, the parse cache and the counters; registered filters stay."""
    _TEMPLATES.clear()
    _CACHE.clear()
    for key in _STATS:
        _STATS[key] = 0


def preload_templates(names):
    """Parses the named templates now, so a syntax error shows up before the first render."""
    for name in names:
        compile_template(name)
    return len(names)


# ----------------------------------------------------------------------------
# Escaping helpers
# ----------------------------------------------------------------------------

def escape_html(value):
    """Escapes text for HTML unless it is already marked Safe."""
    if isinstance(value, Safe):
        return value
    return Safe(html.escape(to_text(value), quote=True))


def to_text(value):
    """Converts a value to the text a template prints: None is empty, booleans are lowercase."""
    if value is None:
        return ""
    if value is True:
        return "true"
    if value is False:
        return "false"
    return str(value)


def strip_tags(text):
    """Removes anything that looks like an HTML tag from the text."""
    return re.sub(r"<[^>]*>", "", text)


def slugify_text(text):
    """Lowercases text and joins its words with hyphens."""
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


# ----------------------------------------------------------------------------
# Lexer: source text to tokens
# ----------------------------------------------------------------------------

_TAG_RE = re.compile(r"(\{\{-?.*?-?\}\}|\{%-?.*?-?%\}|\{#.*?#\})", re.S)


@dataclass
class Token:
    """One piece of a template: text, a variable tag, a block tag or a comment."""
    kind: str
    text: str
    line: int


def tokenize(source):
    """Splits template source into text, variable, block and comment tokens with line numbers."""
    tokens = []
    line = 1
    for piece in _TAG_RE.split(source):
        if piece == "":
            continue
        if piece.startswith("{{"):
            tokens.append(Token("var", piece[2:-2], line))
        elif piece.startswith("{%"):
            tokens.append(Token("block", piece[2:-2], line))
        elif piece.startswith("{#"):
            tokens.append(Token("comment", piece[2:-2], line))
        else:
            tokens.append(Token("text", piece, line))
        line += piece.count("\n")
    return trim_whitespace(tokens)


def trim_whitespace(tokens):
    """Applies `-` markers: `{{-` and `{%-` strip text before the tag, `-}}` and `-%}` strip text after."""
    for i, token in enumerate(tokens):
        if token.kind in ("var", "block"):
            if token.text.startswith("-") and i > 0 and tokens[i - 1].kind == "text":
                tokens[i - 1].text = tokens[i - 1].text.rstrip()
            if token.text.endswith("-") and i + 1 < len(tokens) and tokens[i + 1].kind == "text":
                tokens[i + 1].text = tokens[i + 1].text.lstrip()
            token.text = token.text.strip("-").strip()
    return [t for t in tokens if t.kind != "comment" and not (t.kind == "text" and t.text == "")]


# ----------------------------------------------------------------------------
# Expressions: lexer, parser and evaluator
# ----------------------------------------------------------------------------

_EXPR_RE = re.compile(r"\s*(?:(?P<num>\d+(?:\.\d+)?)|(?P<str>'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\")|(?P<name>[A-Za-z_][A-Za-z0-9_]*)|(?P<op>==|!=|<=|>=|[-+*/%<>()\[\],.|]))")


def lex_expr(text, line=None):
    """Splits an expression into (kind, value) tokens."""
    tokens = []
    pos = 0
    text = text.rstrip()
    while pos < len(text):
        match = _EXPR_RE.match(text, pos)
        if not match or match.end() == pos:
            raise TemplateSyntaxError("bad character in expression: %r" % text[pos:pos + 5], line)
        pos = match.end()
        kind = match.lastgroup
        value = match.group(kind)
        if kind == "str":
            value = bytes(value[1:-1], "utf-8").decode("unicode_escape")
        elif kind == "num":
            value = float(value) if "." in value else int(value)
        tokens.append((kind, value))
    return tokens


class ExprParser:
    """Recursive descent parser for expressions; it produces nested tuples."""

    def __init__(self, tokens, line=None):
        self.tokens = tokens
        self.pos = 0
        self.line = line

    def peek(self):
        return self.tokens[self.pos] if self.pos < len(self.tokens) else (None, None)

    def take(self):
        token = self.peek()
        self.pos += 1
        return token

    def accept(self, kind, value):
        if self.peek() == (kind, value):
            self.pos += 1
            return True
        return False

    def expect(self, kind, value):
        if not self.accept(kind, value):
            raise TemplateSyntaxError("expected %r in expression" % value, self.line)


def parse_expression(text, line=None):
    """Parses an expression with optional `| filter(args)` pipes and returns its tree."""
    parser = ExprParser(lex_expr(text, line), line)
    tree = parse_pipe(parser)
    if parser.peek() != (None, None):
        raise TemplateSyntaxError("unexpected %r in expression" % (parser.peek()[1],), line)
    return tree


def parse_pipe(parser):
    """Parses `value | filter | filter(arg, arg)`."""
    node = parse_or(parser)
    while parser.accept("op", "|"):
        kind, name = parser.take()
        if kind != "name":
            raise TemplateSyntaxError("filter name expected after |", parser.line)
        args = []
        if parser.accept("op", "("):
            while not parser.accept("op", ")"):
                args.append(parse_or(parser))
                parser.accept("op", ",")
        node = ("filter", node, name, args)
    return node


def parse_or(parser):
    """Parses `a or b`."""
    node = parse_and(parser)
    while parser.accept("name", "or"):
        node = ("or", node, parse_and(parser))
    return node


def parse_and(parser):
    """Parses `a and b`."""
    node = parse_not(parser)
    while parser.accept("name", "and"):
        node = ("and", node, parse_not(parser))
    return node


def parse_not(parser):
    """Parses `not a`."""
    if parser.accept("name", "not"):
        return ("not", parse_not(parser))
    return parse_compare(parser)


def parse_compare(parser):
    """Parses comparisons including `in` and `not in`."""
    node = parse_sum(parser)
    while True:
        kind, value = parser.peek()
        if kind == "op" and value in ("==", "!=", "<", ">", "<=", ">="):
            parser.take()
            node = ("cmp", value, node, parse_sum(parser))
        elif (kind, value) == ("name", "in"):
            parser.take()
            node = ("cmp", "in", node, parse_sum(parser))
        elif (kind, value) == ("name", "not") and parser.tokens[parser.pos + 1:parser.pos + 2] == [("name", "in")]:
            parser.pos += 2
            node = ("cmp", "not in", node, parse_sum(parser))
        else:
            return node


def parse_sum(parser):
    """Parses `a + b` and `a - b`."""
    node = parse_product(parser)
    while parser.peek() in (("op", "+"), ("op", "-")):
        node = ("bin", parser.take()[1], node, parse_product(parser))
    return node


def parse_product(parser):
    """Parses `a * b`, `a / b` and `a % b`."""
    node = parse_unary(parser)
    while parser.peek() in (("op", "*"), ("op", "/"), ("op", "%")):
        node = ("bin", parser.take()[1], node, parse_unary(parser))
    return node


def parse_unary(parser):
    """Parses a leading minus."""
    if parser.accept("op", "-"):
        return ("neg", parse_unary(parser))
    return parse_postfix(parser)


def parse_postfix(parser):
    """Parses `.name` and `[index]` after a primary value."""
    node = parse_primary(parser)
    while True:
        if parser.accept("op", "."):
            kind, name = parser.take()
            if kind != "name":
                raise TemplateSyntaxError("name expected after .", parser.line)
            node = ("attr", node, name)
        elif parser.accept("op", "["):
            index = parse_or(parser)
            parser.expect("op", "]")
            node = ("index", node, index)
        else:
            return node


def parse_name_or_macro(parser, name):
    """Parses a variable name, or a macro call such as `name(a, b)` when a parenthesis follows."""
    if parser.peek() != ("op", "("):
        return ("name", name)
    parser.take()
    args = []
    while not parser.accept("op", ")"):
        args.append(parse_or(parser))
        parser.accept("op", ",")
    return ("macro", name, args)


def parse_primary(parser):
    """Parses numbers, strings, names, literals, lists and parenthesized expressions."""
    kind, value = parser.take()
    if kind in ("num", "str"):
        return ("lit", value)
    if kind == "name":
        literals = {"true": True, "false": False, "none": None, "True": True, "False": False, "None": None}
        return ("lit", literals[value]) if value in literals else parse_name_or_macro(parser, value)
    if (kind, value) == ("op", "("):
        node = parse_pipe(parser)
        parser.expect("op", ")")
        return node
    if (kind, value) == ("op", "["):
        items = []
        while not parser.accept("op", "]"):
            items.append(parse_or(parser))
            parser.accept("op", ",")
        return ("list", items)
    raise TemplateSyntaxError("unexpected %r in expression" % (value,), parser.line)


class Context:
    """Variable scopes for one render; inner scopes hide outer ones."""

    def __init__(self, data=None, strict=False, autoescape=True):
        self.scopes = [dict(data or {})]
        self.macros = {}
        self.strict = strict
        self.autoescape = autoescape
        self.depth = 0

    def push(self, values=None):
        self.scopes.append(dict(values or {}))

    def pop(self):
        self.scopes.pop()

    def set(self, name, value):
        self.scopes[-1][name] = value

    def lookup(self, name):
        for scope in reversed(self.scopes):
            if name in scope:
                return scope[name]
        if self.strict:
            raise TemplateRuntimeError("undefined variable: " + name)
        return None


def get_member(value, name):
    """Reads `value.name` from a dict key or an attribute; a missing member is None."""
    if isinstance(value, dict):
        return value.get(name)
    return getattr(value, name, None)


def eval_expr(node, ctx):
    """Evaluates an expression tree against a context."""
    kind = node[0]
    if kind == "lit":
        return node[1]
    if kind == "name":
        return ctx.lookup(node[1])
    if kind == "list":
        return [eval_expr(item, ctx) for item in node[1]]
    if kind == "attr":
        return get_member(eval_expr(node[1], ctx), node[2])
    if kind == "index":
        return eval_index(eval_expr(node[1], ctx), eval_expr(node[2], ctx))
    if kind == "macro":
        return Safe(call_macro(node[1], [eval_expr(a, ctx) for a in node[2]], ctx))
    if kind == "filter":
        args = [eval_expr(a, ctx) for a in node[3]]
        return get_filter(node[2])(eval_expr(node[1], ctx), *args)
    return eval_operator(node, ctx)


def eval_index(container, index):
    """Reads `container[index]`; an index that is out of range or missing gives None."""
    try:
        return container[index]
    except (KeyError, IndexError, TypeError):
        return None


def eval_operator(node, ctx):
    """Evaluates and, or, not, negation, arithmetic and comparison nodes."""
    kind = node[0]
    if kind == "or":
        left = eval_expr(node[1], ctx)
        return left if truthy(left) else eval_expr(node[2], ctx)
    if kind == "and":
        left = eval_expr(node[1], ctx)
        return eval_expr(node[2], ctx) if truthy(left) else left
    if kind == "not":
        return not truthy(eval_expr(node[1], ctx))
    if kind == "neg":
        return -eval_expr(node[1], ctx)
    left, right = eval_expr(node[2], ctx), eval_expr(node[3], ctx)
    return apply_binary(node[1], left, right) if kind == "bin" else apply_compare(node[1], left, right)


def truthy(value):
    """Template truthiness: None, false, zero and empty containers are false."""
    return bool(value)


def apply_binary(op, left, right):
    """Applies + - * / % to two values; + also joins text and lists."""
    try:
        if op == "+":
            return left + right
        if op == "-":
            return left - right
        if op == "*":
            return left * right
        if op == "/":
            return left / right
        return left % right
    except (TypeError, ZeroDivisionError) as error:
        raise TemplateRuntimeError("cannot compute %r %s %r: %s" % (left, op, right, error))


def apply_compare(op, left, right):
    """Applies a comparison; ordering of values that cannot be ordered is false."""
    if op == "==":
        return left == right
    if op == "!=":
        return left != right
    if op in ("in", "not in"):
        found = right is not None and left in right
        return found if op == "in" else not found
    try:
        return {"<": left < right, ">": left > right, "<=": left <= right, ">=": left >= right}[op]
    except TypeError:
        return False


# ----------------------------------------------------------------------------
# Parser: tokens to nodes
# ----------------------------------------------------------------------------

@dataclass
class TextNode:
    text: str


@dataclass
class VarNode:
    expr: tuple
    line: int


@dataclass
class IfNode:
    branches: list
    otherwise: list


@dataclass
class ForNode:
    var: str
    iterable: tuple
    body: list
    otherwise: list
    line: int


@dataclass
class SetNode:
    name: str
    expr: tuple


@dataclass
class IncludeNode:
    name: str
    line: int


@dataclass
class MacroNode:
    name: str
    params: list
    body: list


@dataclass
class CallNode:
    name: str
    args: list
    line: int


def parse_tokens(tokens):
    """Turns a token list into a list of nodes; unclosed or stray blocks are syntax errors."""
    nodes, stop = parse_body(tokens, [0], ())
    if stop is not None:
        raise TemplateSyntaxError("unexpected {%% %s %%}" % stop.text, stop.line)
    return nodes


def parse_body(tokens, cursor, stops):
    """Parses nodes until a block tag whose first word is in stops; returns (nodes, that token)."""
    nodes = []
    while cursor[0] < len(tokens):
        token = tokens[cursor[0]]
        cursor[0] += 1
        if token.kind == "text":
            nodes.append(TextNode(token.text))
        elif token.kind == "var":
            nodes.append(VarNode(parse_expression(token.text, token.line), token.line))
        else:
            word = token.text.split(None, 1)[0] if token.text else ""
            if word in stops:
                return nodes, token
            nodes.append(parse_block(tokens, cursor, token, word))
    if stops:
        raise TemplateSyntaxError("missing {%% %s %%}" % stops[-1], tokens[-1].line if tokens else None)
    return nodes, None


def parse_block(tokens, cursor, token, word):
    """Parses one block tag and its body into a node."""
    rest = token.text[len(word):].strip()
    if word == "if":
        return parse_if(tokens, cursor, token, rest)
    if word == "for":
        return parse_for(tokens, cursor, token, rest)
    if word == "set":
        name, _, expr = rest.partition("=")
        return SetNode(name.strip(), parse_expression(expr, token.line))
    if word == "include":
        return IncludeNode(rest.strip("'\" "), token.line)
    if word == "macro":
        return parse_macro(tokens, cursor, token, rest)
    if word == "call":
        match = re.match(r"(\w+)\((.*)\)$", rest, re.S)
        if not match:
            raise TemplateSyntaxError("call needs name(args)", token.line)
        return CallNode(match.group(1), split_arguments(match.group(2), token.line), token.line)
    raise TemplateSyntaxError("unknown block: " + (word or "empty"), token.line)


def split_arguments(text, line):
    """Splits `a, f(b, c), [1, 2]` at top level commas and parses each argument."""
    parts, depth, current = [], 0, ""
    for char in text:
        depth += char in "(["
        depth -= char in ")]"
        if char == "," and depth == 0:
            parts.append(current)
            current = ""
        else:
            current += char
    if current.strip():
        parts.append(current)
    return [parse_expression(p, line) for p in parts]


def parse_if(tokens, cursor, token, rest):
    """Parses if, elif, else and endif."""
    branches = []
    condition = parse_expression(rest, token.line)
    while True:
        body, stop = parse_body(tokens, cursor, ("elif", "else", "endif"))
        branches.append((condition, body))
        word = stop.text.split(None, 1)[0]
        if word == "elif":
            condition = parse_expression(stop.text[4:], stop.line)
        elif word == "else":
            otherwise, _end = parse_body(tokens, cursor, ("endif",))
            return IfNode(branches, otherwise)
        else:
            return IfNode(branches, [])


def parse_for(tokens, cursor, token, rest):
    """Parses `for name in expr`, an optional else branch and endfor."""
    match = re.match(r"(\w+)\s+in\s+(.+)$", rest, re.S)
    if not match:
        raise TemplateSyntaxError("for needs `name in expression`", token.line)
    body, stop = parse_body(tokens, cursor, ("else", "endfor"))
    otherwise = []
    if stop.text.split(None, 1)[0] == "else":
        otherwise, _end = parse_body(tokens, cursor, ("endfor",))
    return ForNode(match.group(1), parse_expression(match.group(2), token.line), body, otherwise, token.line)


def parse_macro(tokens, cursor, token, rest):
    """Parses `macro name(a, b)` up to endmacro."""
    match = re.match(r"(\w+)\((.*)\)$", rest)
    if not match:
        raise TemplateSyntaxError("macro needs name(params)", token.line)
    params = [p.strip() for p in match.group(2).split(",") if p.strip()]
    body, _stop = parse_body(tokens, cursor, ("endmacro",))
    return MacroNode(match.group(1), params, body)


def parse_source(source):
    """Parses template source text into nodes."""
    _STATS["parses"] += 1
    return parse_tokens(tokenize(source))


# ----------------------------------------------------------------------------
# Renderer: nodes to text
# ----------------------------------------------------------------------------

def render_nodes(nodes, ctx):
    """Renders a list of nodes to one string."""
    out = []
    for node in nodes:
        out.append(render_node(node, ctx))
    return "".join(out)


def render_node(node, ctx):
    """Renders one node."""
    if isinstance(node, TextNode):
        return node.text
    if isinstance(node, VarNode):
        return render_var(node, ctx)
    if isinstance(node, IfNode):
        return render_if(node, ctx)
    if isinstance(node, ForNode):
        return render_for(node, ctx)
    if isinstance(node, SetNode):
        ctx.set(node.name, eval_expr(node.expr, ctx))
        return ""
    if isinstance(node, IncludeNode):
        return render_include(node, ctx)
    if isinstance(node, MacroNode):
        ctx.macros[node.name] = node
        return ""
    return render_call(node, ctx)


def render_var(node, ctx):
    """Renders a variable tag, escaping the value when autoescape is on."""
    value = eval_expr(node.expr, ctx)
    if ctx.autoescape and not isinstance(value, Safe):
        return str(escape_html(value))
    return to_text(value)


def render_if(node, ctx):
    """Renders the first branch whose condition is true, or the else branch."""
    for condition, body in node.branches:
        if truthy(eval_expr(condition, ctx)):
            return render_nodes(body, ctx)
    return render_nodes(node.otherwise, ctx)


def loop_info(index, total):
    """Returns the `loop` object a for body can read."""
    return {"index": index + 1, "index0": index, "first": index == 0, "last": index == total - 1, "length": total}


def render_for(node, ctx):
    """Renders a for loop; an empty or missing iterable renders the else branch."""
    items = eval_expr(node.iterable, ctx)
    if isinstance(items, dict):
        items = list(items.items())
    items = list(items) if items is not None else []
    if len(items) > MAX_LOOP_ITEMS:
        raise TemplateRuntimeError("loop over more than %d items" % MAX_LOOP_ITEMS, node.line)
    if not items:
        return render_nodes(node.otherwise, ctx)
    out = []
    for index, item in enumerate(items):
        ctx.push({node.var: item, "loop": loop_info(index, len(items))})
        out.append(render_nodes(node.body, ctx))
        ctx.pop()
    return "".join(out)


def render_include(node, ctx):
    """Renders another registered template with the current variables."""
    if ctx.depth >= MAX_INCLUDE_DEPTH:
        raise TemplateRuntimeError("includes nested deeper than %d" % MAX_INCLUDE_DEPTH, node.line)
    nodes = compile_template(node.name)
    ctx.depth += 1
    try:
        return render_nodes(nodes, ctx)
    finally:
        ctx.depth -= 1


def call_macro(name, values, ctx, line=None):
    """Renders a macro with already evaluated arguments in a fresh inner scope."""
    macro = ctx.macros.get(name)
    if macro is None:
        raise TemplateRuntimeError("unknown macro: " + name, line)
    ctx.push(dict(zip(macro.params, values)))
    try:
        return render_nodes(macro.body, ctx)
    finally:
        ctx.pop()


def render_call(node, ctx):
    """Renders a `call` block: evaluates the arguments and renders the macro."""
    return call_macro(node.name, [eval_expr(a, ctx) for a in node.args], ctx, node.line)


# ----------------------------------------------------------------------------
# Compiling and the public render functions
# ----------------------------------------------------------------------------

def compile_template(name):
    """Returns the parsed nodes of a registered template, using the parse cache."""
    if name in _CACHE:
        _STATS["cache_hits"] += 1
        return _CACHE[name]
    if name not in _TEMPLATES:
        raise TemplateRuntimeError("unknown template: " + name)
    _CACHE[name] = parse_source(_TEMPLATES[name])
    return _CACHE[name]


def render_string(source, data=None, strict=False, autoescape=True):
    """Renders template source text with the given variables."""
    _STATS["renders"] += 1
    return render_nodes(parse_source(source), Context(data, strict, autoescape))


def render_template(name, data=None, strict=False, autoescape=True):
    """Renders a registered template by name."""
    _STATS["renders"] += 1
    return render_nodes(compile_template(name), Context(data, strict, autoescape))


# ----------------------------------------------------------------------------
# Filters
# ----------------------------------------------------------------------------

@register_filter("upper")
def filter_upper(value):
    """Uppercases text."""
    return to_text(value).upper()


@register_filter("lower")
def filter_lower(value):
    """Lowercases text."""
    return to_text(value).lower()


@register_filter("title")
def filter_title(value):
    """Capitalizes every word."""
    return to_text(value).title()


@register_filter("capitalize")
def filter_capitalize(value):
    """Capitalizes the first letter and lowercases the rest."""
    return to_text(value).capitalize()


@register_filter("trim")
def filter_trim(value):
    """Removes white space at both ends."""
    return to_text(value).strip()


@register_filter("length")
def filter_length(value):
    """Returns the length of text or a container; None has length 0."""
    return 0 if value is None else len(value)


@register_filter("default")
def filter_default(value, fallback=""):
    """Returns the fallback when the value is None or an empty string."""
    return fallback if value is None or value == "" else value


@register_filter("join")
def filter_join(value, separator=", "):
    """Joins the items of a list into text."""
    return separator.join(to_text(v) for v in (value or []))


@register_filter("first")
def filter_first(value):
    """Returns the first item or None."""
    return value[0] if value else None


@register_filter("last")
def filter_last(value):
    """Returns the last item or None."""
    return value[-1] if value else None


@register_filter("reverse")
def filter_reverse(value):
    """Returns a reversed copy of a list or text."""
    return value[::-1]


@register_filter("sort")
def filter_sort(value, key=None):
    """Sorts a list, by a member name when given."""
    if key is None:
        return sorted(value)
    return sorted(value, key=lambda item: get_member(item, key))


@register_filter("unique")
def filter_unique(value):
    """Removes repeated items and keeps the first occurrence of each."""
    seen, result = [], []
    for item in value:
        if item not in seen:
            seen.append(item)
            result.append(item)
    return result


@register_filter("sum")
def filter_sum(value, start=0):
    """Adds the numbers of a list to a start value."""
    return sum(value, start)


@register_filter("min")
def filter_min(value):
    """Returns the smallest item or None."""
    return min(value) if value else None


@register_filter("max")
def filter_max(value):
    """Returns the largest item or None."""
    return max(value) if value else None


@register_filter("abs")
def filter_abs(value):
    """Returns the absolute value."""
    return abs(value)


@register_filter("round")
def filter_round(value, digits=0):
    """Rounds half away from zero to the given number of digits."""
    factor = 10 ** digits
    rounded = math.floor(abs(value) * factor + 0.5) / factor * (1 if value >= 0 else -1)
    return int(rounded) if digits == 0 else rounded


@register_filter("int")
def filter_int(value, fallback=0):
    """Converts to an integer, or returns the fallback."""
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return fallback


@register_filter("float")
def filter_float(value, fallback=0.0):
    """Converts to a float, or returns the fallback."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return fallback


@register_filter("string")
def filter_string(value):
    """Converts to the text a template would print."""
    return to_text(value)


@register_filter("replace")
def filter_replace(value, old, new):
    """Replaces every occurrence of old with new."""
    return to_text(value).replace(old, new)


@register_filter("truncate")
def filter_truncate(value, length=30, ending="..."):
    """Cuts text to a length, ending with a marker when it was cut."""
    text = to_text(value)
    return text if len(text) <= length else text[: max(0, length - len(ending))] + ending


@register_filter("wordcount")
def filter_wordcount(value):
    """Counts words."""
    return len(to_text(value).split())


@register_filter("center")
def filter_center(value, width=20):
    """Centers text in a field of the given width."""
    return to_text(value).center(width)


@register_filter("ljust")
def filter_ljust(value, width=20):
    """Left aligns text in a field of the given width."""
    return to_text(value).ljust(width)


@register_filter("rjust")
def filter_rjust(value, width=20):
    """Right aligns text in a field of the given width."""
    return to_text(value).rjust(width)


@register_filter("indent")
def filter_indent(value, width=4):
    """Indents every line after the first by the given number of spaces."""
    lines = to_text(value).split("\n")
    return ("\n" + " " * width).join(lines)


@register_filter("escape")
def filter_escape(value):
    """Escapes HTML special characters and marks the result safe."""
    return escape_html(value)


@register_filter("safe")
def filter_safe(value):
    """Marks text as safe so autoescape leaves it alone."""
    return Safe(to_text(value))


@register_filter("striptags")
def filter_striptags(value):
    """Removes HTML tags."""
    return strip_tags(to_text(value))


@register_filter("urlencode")
def filter_urlencode(value):
    """Percent encodes text for use in a URL."""
    return urllib.parse.quote(to_text(value), safe="")


@register_filter("slugify")
def filter_slugify(value):
    """Turns text into a lowercase hyphenated slug."""
    return slugify_text(to_text(value))


@register_filter("json")
def filter_json(value, indent=None):
    """Serializes a value as JSON."""
    return json.dumps(value, indent=indent, sort_keys=True)


@register_filter("batch")
def filter_batch(value, size):
    """Splits a list into lists of the given size."""
    items = list(value)
    return [items[i:i + size] for i in range(0, len(items), size)]


@register_filter("pluralize")
def filter_pluralize(value, singular="", plural="s"):
    """Returns the plural suffix unless the number is exactly one."""
    return singular if value == 1 else plural


@register_filter("yesno")
def filter_yesno(value, words="yes,no,maybe"):
    """Maps true, false and None to the words of a comma separated list."""
    parts = words.split(",")
    if value is None and len(parts) > 2:
        return parts[2]
    return parts[0] if value else parts[1]


@register_filter("filesize")
def filter_filesize(value):
    """Formats a byte count such as 1536 as `1.5 KB`."""
    size = float(value)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return "%d B" % size if unit == "B" else "%.1f %s" % (size, unit)
        size /= 1024


@register_filter("ordinal")
def filter_ordinal(value):
    """Formats 1 as `1st`, 2 as `2nd`, 11 as `11th`."""
    n = int(value)
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return "%d%s" % (n, suffix)


@register_filter("split")
def filter_split(value, separator=None):
    """Splits text into a list."""
    return to_text(value).split(separator)


@register_filter("keys")
def filter_keys(value):
    """Returns the keys of a dict as a sorted list."""
    return sorted(value.keys())


@register_filter("values")
def filter_values(value):
    """Returns the values of a dict in key order."""
    return [value[k] for k in sorted(value.keys())]


@register_filter("render")
def filter_render(value, extra=None):
    """Renders a text as a template with the current registered templates and the given variables."""
    return Safe(render_string(to_text(value), extra or {}))
