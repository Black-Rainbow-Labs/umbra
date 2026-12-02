"""The api part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import _STATS
from .context import Context
from .cache import compile_template, parse_source
from .render import call_macro, render_nodes


def preload_templates(names):
    """Parses the named templates now, so a syntax error shows up before the first render."""
    for name in names:
        compile_template(name)
    return len(names)


def new_context(data=None, strict=False, autoescape=True):
    """Builds a Context whose macro calls are rendered by call_macro."""
    ctx = Context(data, strict, autoescape)
    ctx.macro_caller = call_macro
    return ctx


def render_string(source, data=None, strict=False, autoescape=True):
    """Renders template source text with the given variables."""
    _STATS["renders"] += 1
    return render_nodes(parse_source(source), new_context(data, strict, autoescape))


def render_template(name, data=None, strict=False, autoescape=True):
    """Renders a registered template by name."""
    _STATS["renders"] += 1
    return render_nodes(compile_template(name), new_context(data, strict, autoescape))
