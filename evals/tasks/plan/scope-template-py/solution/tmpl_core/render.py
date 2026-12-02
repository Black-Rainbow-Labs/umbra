"""The render part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import MAX_INCLUDE_DEPTH, MAX_LOOP_ITEMS, Safe, TemplateRuntimeError, escape_html, to_text
from .evaluator import eval_expr, truthy
from .nodes import ForNode, IfNode, IncludeNode, MacroNode, SetNode, TextNode, VarNode
from .cache import compile_template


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
