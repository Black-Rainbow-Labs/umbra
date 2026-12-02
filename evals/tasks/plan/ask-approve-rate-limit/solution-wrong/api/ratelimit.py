"""Sliding window limiter: at most the configured number of requests for each api key in any 60 seconds."""

import math

from . import config
from .errors import ApiError

WINDOW = 60
_seen = {}


def check_and_record(caller, now):
    """Records a request for the caller, or raises a 429 ApiError with a Retry-After header when over the limit.

    A refused request is not recorded, so it does not extend the block.
    """
    limit = int(config.get("API_RATE_LIMIT"))
    recent = [t for t in _seen.get(caller, []) if now - t < WINDOW]
    if len(recent) >= limit:
        wait = math.ceil(recent[0] + WINDOW - now)
        raise ApiError(429, "rate_limited", f"too many requests, retry in {wait} seconds", {"Retry-After": str(wait)})
    recent.append(now)
    _seen[caller] = recent
