"""The filters_text2 part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import Safe, escape_html, register_filter, slugify_text, strip_tags, to_text


@register_filter("replace")
def filter_replace(value, old, new):
    """Replaces every occurrence of old with new."""
    return to_text(value).replace(old, new)


@register_filter("truncate")
def filter_truncate(value, length=30, ending="..."):
    """Cuts text to a length, ending with a marker when it was cut."""
    text = to_text(value)
    return text if len(text) <= length else text[: max(0, length - len(ending))] + ending


@register_filter("wordcount")
def filter_wordcount(value):
    """Counts words."""
    return len(to_text(value).split())


@register_filter("center")
def filter_center(value, width=20):
    """Centers text in a field of the given width."""
    return to_text(value).center(width)


@register_filter("ljust")
def filter_ljust(value, width=20):
    """Left aligns text in a field of the given width."""
    return to_text(value).ljust(width)


@register_filter("rjust")
def filter_rjust(value, width=20):
    """Right aligns text in a field of the given width."""
    return to_text(value).rjust(width)


@register_filter("indent")
def filter_indent(value, width=4):
    """Indents every line after the first by the given number of spaces."""
    lines = to_text(value).split("\n")
    return ("\n" + " " * width).join(lines)


@register_filter("escape")
def filter_escape(value):
    """Escapes HTML special characters and marks the result safe."""
    return escape_html(value)


@register_filter("safe")
def filter_safe(value):
    """Marks text as safe so autoescape leaves it alone."""
    return Safe(to_text(value))


@register_filter("striptags")
def filter_striptags(value):
    """Removes HTML tags."""
    return strip_tags(to_text(value))


@register_filter("urlencode")
def filter_urlencode(value):
    """Percent encodes text for use in a URL."""
    return urllib.parse.quote(to_text(value), safe="")


@register_filter("slugify")
def filter_slugify(value):
    """Turns text into a lowercase hyphenated slug."""
    return slugify_text(to_text(value))
