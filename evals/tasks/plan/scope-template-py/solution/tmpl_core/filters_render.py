"""The filters_render part of tmpl."""
from dataclasses import dataclass, field
import html
import json
import math
import re
import urllib.parse
from .state import Safe, register_filter, to_text
from .api import render_string


@register_filter("render")
def filter_render(value, extra=None):
    """Renders a text as a template with the current registered templates and the given variables."""
    return Safe(render_string(to_text(value), extra or {}))
