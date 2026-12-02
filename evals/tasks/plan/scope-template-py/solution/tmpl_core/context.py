"""The context part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import TemplateRuntimeError


class Context:
    """Variable scopes for one render; inner scopes hide outer ones."""

    def __init__(self, data=None, strict=False, autoescape=True):
        self.scopes = [dict(data or {})]
        self.macros = {}
        self.strict = strict
        self.autoescape = autoescape
        self.depth = 0
        self.macro_caller = None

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
