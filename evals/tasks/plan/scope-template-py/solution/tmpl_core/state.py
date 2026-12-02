"""The state part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse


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
