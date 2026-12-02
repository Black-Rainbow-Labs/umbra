import os
import tempfile
import unittest

from uploads import quota, storage
from uploads.handler import handle_upload


class QuotaLimitTests(unittest.TestCase):
    def setUp(self):
        storage.STORAGE_DIR = tempfile.mkdtemp()
        os.environ["UPLOAD_QUOTA_MB"] = "1"

    def tearDown(self):
        del os.environ["UPLOAD_QUOTA_MB"]

    def test_limit_over_quota(self):
        r = handle_upload({"user": "u", "files": [{"name": "a.txt", "data": b"x" * (quota.MB + 1)}]})
        self.assertEqual(r["body"]["error"]["code"], "quota_exceeded")

    def test_limit_under_quota(self):
        r = handle_upload({"user": "u", "files": [{"name": "a.txt", "data": b"x" * 10}]})
        self.assertEqual(r["status"], 200)

    def test_limit_quota_counts_stored_files(self):
        handle_upload({"user": "u", "files": [{"name": "a.txt", "data": b"x" * (quota.MB - 5)}]})
        r = handle_upload({"user": "u", "files": [{"name": "b.txt", "data": b"x" * 10}]})
        self.assertEqual(r["status"], 413)


if __name__ == "__main__":
    unittest.main()
