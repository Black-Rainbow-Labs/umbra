"""The grammar part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import TemplateSyntaxError
from .exprtokens import ExprParser, lex_expr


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
