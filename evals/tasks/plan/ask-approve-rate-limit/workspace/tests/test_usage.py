import unittest

from api import store, usage
from api.server import handle


class UsageTests(unittest.TestCase):
    def setUp(self):
        store.reset()

    def test_usage_counts_each_authenticated_request(self):
        handle({"path": "/items", "api_key": "k-bob-1"}, now=1000)
        handle({"path": "/tags", "api_key": "k-bob-1"}, now=1001)
        self.assertEqual(usage.counts_by_key(), {"k-bob-1": 2})

    def test_usage_ignores_public_endpoints(self):
        handle({"path": "/health"}, now=1000)
        self.assertEqual(usage.counts_by_key(), {})

    def test_usage_is_cleared_by_reset(self):
        handle({"path": "/items", "api_key": "k-cy-1"}, now=1000)
        store.reset()
        self.assertEqual(usage.counts_by_key(), {})

    def test_usage_is_part_of_the_metrics_body(self):
        handle({"path": "/items", "api_key": "k-cy-1"}, now=1000)
        body = handle({"path": "/metrics"}, now=1001)["body"]
        self.assertEqual(body["requests_by_key"], {"k-cy-1": 1})


if __name__ == "__main__":
    unittest.main()
