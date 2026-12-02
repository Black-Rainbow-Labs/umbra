"""The filters_list part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import register_filter
from .evaluator import get_member


@register_filter("first")
def filter_first(value):
    """Returns the first item or None."""
    return value[0] if value else None


@register_filter("last")
def filter_last(value):
    """Returns the last item or None."""
    return value[-1] if value else None


@register_filter("reverse")
def filter_reverse(value):
    """Returns a reversed copy of a list or text."""
    return value[::-1]


@register_filter("sort")
def filter_sort(value, key=None):
    """Sorts a list, by a member name when given."""
    if key is None:
        return sorted(value)
    return sorted(value, key=lambda item: get_member(item, key))


@register_filter("unique")
def filter_unique(value):
    """Removes repeated items and keeps the first occurrence of each."""
    seen, result = [], []
    for item in value:
        if item not in seen:
            seen.append(item)
            result.append(item)
    return result


@register_filter("sum")
def filter_sum(value, start=0):
    """Adds the numbers of a list to a start value."""
    return sum(value, start)


@register_filter("min")
def filter_min(value):
    """Returns the smallest item or None."""
    return min(value) if value else None


@register_filter("max")
def filter_max(value):
    """Returns the largest item or None."""
    return max(value) if value else None
