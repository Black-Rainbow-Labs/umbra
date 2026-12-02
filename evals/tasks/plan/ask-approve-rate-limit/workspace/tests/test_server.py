import unittest

from api.server import handle


class ServerTests(unittest.TestCase):
    def test_health_needs_no_key(self):
        self.assertEqual(handle({"path": "/health"}, now=1000)["status"], 200)

    def test_unknown_key_is_rejected(self):
        self.assertEqual(handle({"path": "/items", "api_key": "nope"}, now=1000)["status"], 401)

    def test_unknown_route(self):
        self.assertEqual(handle({"path": "/zzz", "api_key": "k-bob-1"}, now=1000)["status"], 404)


if __name__ == "__main__":
    unittest.main()
