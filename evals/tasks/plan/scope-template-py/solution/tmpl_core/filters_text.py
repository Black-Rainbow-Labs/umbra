"""The filters_text part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import register_filter, to_text


@register_filter("upper")
def filter_upper(value):
    """Uppercases text."""
    return to_text(value).upper()


@register_filter("lower")
def filter_lower(value):
    """Lowercases text."""
    return to_text(value).lower()


@register_filter("title")
def filter_title(value):
    """Capitalizes every word."""
    return to_text(value).title()


@register_filter("capitalize")
def filter_capitalize(value):
    """Capitalizes the first letter and lowercases the rest."""
    return to_text(value).capitalize()


@register_filter("trim")
def filter_trim(value):
    """Removes white space at both ends."""
    return to_text(value).strip()


@register_filter("length")
def filter_length(value):
    """Returns the length of text or a container; None has length 0."""
    return 0 if value is None else len(value)


@register_filter("default")
def filter_default(value, fallback=""):
    """Returns the fallback when the value is None or an empty string."""
    return fallback if value is None or value == "" else value


@register_filter("join")
def filter_join(value, separator=", "):
    """Joins the items of a list into text."""
    return separator.join(to_text(v) for v in (value or []))
