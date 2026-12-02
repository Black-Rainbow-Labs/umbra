"""The nodes part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse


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
