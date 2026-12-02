"""The filters_num part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import register_filter, to_text


@register_filter("abs")
def filter_abs(value):
    """Returns the absolute value."""
    return abs(value)


@register_filter("round")
def filter_round(value, digits=0):
    """Rounds half away from zero to the given number of digits."""
    factor = 10 ** digits
    rounded = math.floor(abs(value) * factor + 0.5) / factor * (1 if value >= 0 else -1)
    return int(rounded) if digits == 0 else rounded


@register_filter("int")
def filter_int(value, fallback=0):
    """Converts to an integer, or returns the fallback."""
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return fallback


@register_filter("float")
def filter_float(value, fallback=0.0):
    """Converts to a float, or returns the fallback."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return fallback


@register_filter("string")
def filter_string(value):
    """Converts to the text a template would print."""
    return to_text(value)
