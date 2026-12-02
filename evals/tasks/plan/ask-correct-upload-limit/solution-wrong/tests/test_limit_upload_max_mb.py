import tempfile
import unittest

from uploads import limits, storage
from uploads.handler import handle_upload

MB = limits.MB


def upload(*sizes):
    return handle_upload({"user": "u", "files": [{"name": f"f{i}.txt", "data": b"x" * s} for i, s in enumerate(sizes)]})


class MaxUploadLimitTests(unittest.TestCase):
    def setUp(self):
        storage.STORAGE_DIR = tempfile.mkdtemp()

    def test_limit_one_file_over_the_limit_is_refused(self):
        self.assertEqual(upload(5 * MB + 1)["body"]["error"]["code"], "too_large")

    def test_limit_each_file_may_be_5_mb(self):
        self.assertEqual(upload(5 * MB, 5 * MB)["status"], 200)

    def test_limit_no_files(self):
        self.assertEqual(handle_upload({"user": "u", "files": []})["body"]["error"]["code"], "no_files")


if __name__ == "__main__":
    unittest.main()
