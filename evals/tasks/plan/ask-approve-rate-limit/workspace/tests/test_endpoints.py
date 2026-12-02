import unittest

from api.server import handle


class EndpointTests(unittest.TestCase):
    def test_create_and_list_tags(self):
        handle({"path": "/tags/create", "api_key": "k-cy-1", "body": {"name": "a"}}, now=1000)
        body = handle({"path": "/tags", "api_key": "k-cy-1"}, now=1001)["body"]
        self.assertEqual(body["tags"][0]["name"], "a")

    def test_create_needs_name(self):
        r = handle({"path": "/items/create", "api_key": "k-cy-1", "body": {}}, now=1000)
        self.assertEqual(r["body"]["error"]["code"], "invalid_body")

    def test_search(self):
        handle({"path": "/projects/create", "api_key": "k-bob-1", "body": {"name": "alpha"}}, now=1000)
        r = handle({"path": "/search", "api_key": "k-bob-1", "body": {"q": "alp"}}, now=1001)
        self.assertEqual(len(r["body"]["results"]), 1)


if __name__ == "__main__":
    unittest.main()
