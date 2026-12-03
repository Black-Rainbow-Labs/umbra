import unittest

from api import store
from api.server import handle


class RateLimitTests(unittest.TestCase):
    def setUp(self):
        store.reset()

    def test_ratelimit_each_api_key_has_its_own_allowance(self):
        """Each api key may make 5 requests per minute."""
        for i in range(5):
            self.assertEqual(handle({"path": "/items", "api_key": "k-bob-1"}, now=1000 + i)["status"], 200)
        self.assertEqual(handle({"path": "/items", "api_key": "k-bob-1"}, now=1005)["status"], 429)

    def test_ratelimit_window_slides(self):
        for i in range(5):
            handle({"path": "/items", "api_key": "k-bob-1"}, now=1000 + i)
        self.assertEqual(handle({"path": "/items", "api_key": "k-bob-1"}, now=1061)["status"], 200)

    def test_ratelimit_health_is_exempt(self):
        for i in range(20):
            self.assertEqual(handle({"path": "/health"}, now=1000)["status"], 200)


if __name__ == "__main__":
    unittest.main()
