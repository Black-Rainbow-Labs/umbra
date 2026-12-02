"""The filters_misc part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import register_filter, to_text


@register_filter("json")
def filter_json(value, indent=None):
    """Serializes a value as JSON."""
    return json.dumps(value, indent=indent, sort_keys=True)


@register_filter("batch")
def filter_batch(value, size):
    """Splits a list into lists of the given size."""
    items = list(value)
    return [items[i:i + size] for i in range(0, len(items), size)]


@register_filter("pluralize")
def filter_pluralize(value, singular="", plural="s"):
    """Returns the plural suffix unless the number is exactly one."""
    return singular if value == 1 else plural


@register_filter("yesno")
def filter_yesno(value, words="yes,no,maybe"):
    """Maps true, false and None to the words of a comma separated list."""
    parts = words.split(",")
    if value is None and len(parts) > 2:
        return parts[2]
    return parts[0] if value else parts[1]


@register_filter("filesize")
def filter_filesize(value):
    """Formats a byte count such as 1536 as `1.5 KB`."""
    size = float(value)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return "%d B" % size if unit == "B" else "%.1f %s" % (size, unit)
        size /= 1024


@register_filter("ordinal")
def filter_ordinal(value):
    """Formats 1 as `1st`, 2 as `2nd`, 11 as `11th`."""
    n = int(value)
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return "%d%s" % (n, suffix)


@register_filter("split")
def filter_split(value, separator=None):
    """Splits text into a list."""
    return to_text(value).split(separator)


@register_filter("keys")
def filter_keys(value):
    """Returns the keys of a dict as a sorted list."""
    return sorted(value.keys())


@register_filter("values")
def filter_values(value):
    """Returns the values of a dict in key order."""
    return [value[k] for k in sorted(value.keys())]
