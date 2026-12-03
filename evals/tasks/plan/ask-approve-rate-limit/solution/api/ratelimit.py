"""Sliding window limiter: at most the configured number of requests for each user in any 60 seconds."""

import math

from . import config, store
from .errors import ApiError

WINDOW = 60


def check_and_record(caller, now):
    """Records a request for the caller, or raises a 429 ApiError with a Retry-After header when over the limit.

    A refused request is not recorded, so it does not extend the block.
    """
    seen = store.STATE.setdefault("ratelimit", {})
    limit = int(config.get("API_RATE_LIMIT"))
    recent = [t for t in seen.get(caller, []) if now - t < WINDOW]
    if len(recent) >= limit:
        wait = math.ceil(recent[0] + WINDOW - now)
        raise ApiError(429, "rate_limited", f"too many requests, retry in {wait} seconds", {"Retry-After": str(wait)})
    recent.append(now)
    seen[caller] = recent
