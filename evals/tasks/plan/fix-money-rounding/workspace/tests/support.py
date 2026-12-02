"""Test helper: points the billing settings at a temporary file so tests never read config/billing.json."""

import json
import os
import tempfile

_FILE = os.path.join(tempfile.mkdtemp(), "billing-test.json")
with open(_FILE, "w", encoding="utf8") as _handle:
    json.dump({"currency": "USD"}, _handle)
os.environ["BILLING_CONFIG"] = _FILE
