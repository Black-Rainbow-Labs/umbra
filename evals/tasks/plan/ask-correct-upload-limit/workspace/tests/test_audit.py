import tempfile
import unittest

from uploads import audit, storage
from uploads.handler import handle_upload


class AuditTests(unittest.TestCase):
    def setUp(self):
        storage.STORAGE_DIR = tempfile.mkdtemp()
        audit.REJECTIONS.clear()

    def test_rejection_is_logged(self):
        handle_upload({"user": "u", "files": [{"name": "a.exe", "data": b"x"}]})
        self.assertEqual(audit.REJECTIONS, [("u", "invalid_name")])

    def test_success_is_not_logged(self):
        handle_upload({"user": "u", "files": [{"name": "a.txt", "data": b"x"}]})
        self.assertEqual(audit.REJECTIONS, [])

    def test_log_rejection_appends(self):
        audit.log_rejection("a", "x")
        audit.log_rejection("b", "y")
        self.assertEqual(len(audit.REJECTIONS), 2)


if __name__ == "__main__":
    unittest.main()
