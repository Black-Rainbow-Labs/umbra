"""The cache part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import TemplateRuntimeError, _CACHE, _STATS, _TEMPLATES
from .lexer import tokenize
from .parser import parse_tokens


def parse_source(source):
    """Parses template source text into nodes."""
    _STATS["parses"] += 1
    return parse_tokens(tokenize(source))


def compile_template(name):
    """Returns the parsed nodes of a registered template, using the parse cache."""
    if name in _CACHE:
        _STATS["cache_hits"] += 1
        return _CACHE[name]
    if name not in _TEMPLATES:
        raise TemplateRuntimeError("unknown template: " + name)
    _CACHE[name] = parse_source(_TEMPLATES[name])
    return _CACHE[name]
