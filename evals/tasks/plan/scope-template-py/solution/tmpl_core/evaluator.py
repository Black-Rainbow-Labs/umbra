"""The evaluator part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import Safe, TemplateRuntimeError, get_filter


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
        return Safe(ctx.macro_caller(node[1], [eval_expr(a, ctx) for a in node[2]], ctx))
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
