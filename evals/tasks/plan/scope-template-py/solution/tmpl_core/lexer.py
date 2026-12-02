"""The lexer part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse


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
