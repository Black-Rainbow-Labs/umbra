"""The parser part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import TemplateSyntaxError
from .grammar import parse_expression
from .nodes import CallNode, ForNode, IfNode, IncludeNode, MacroNode, SetNode, TextNode, VarNode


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
