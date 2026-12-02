import tempfile
import unittest

from uploads import storage
from uploads.handler import handle_upload


class HandlerTests(unittest.TestCase):
    def setUp(self):
        storage.STORAGE_DIR = tempfile.mkdtemp()

    def test_stores_files(self):
        r = handle_upload({"user": "u", "files": [{"name": "a.txt", "data": b"x"}]})
        self.assertEqual(r["status"], 200)
        self.assertEqual(storage.list_files("u"), ["a.txt"])
        self.assertEqual(r["body"]["files"][0]["type"], "text/plain")

    def test_bad_name(self):
        r = handle_upload({"user": "u", "files": [{"name": "../a.txt", "data": b"x"}]})
        self.assertEqual(r["body"]["error"]["code"], "invalid_name")

    def test_bad_extension(self):
        r = handle_upload({"user": "u", "files": [{"name": "a.exe", "data": b"x"}]})
        self.assertEqual(r["status"], 400)


if __name__ == "__main__":
    unittest.main()
