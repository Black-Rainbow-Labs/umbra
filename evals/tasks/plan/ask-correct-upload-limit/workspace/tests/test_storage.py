import tempfile
import unittest

from uploads import storage


class StorageTests(unittest.TestCase):
    def setUp(self):
        storage.STORAGE_DIR = tempfile.mkdtemp()

    def test_save_and_list(self):
        storage.save_file("u", "b.txt", b"12")
        storage.save_file("u", "a.txt", b"1")
        self.assertEqual(storage.list_files("u"), ["a.txt", "b.txt"])

    def test_size_of(self):
        storage.save_file("u", "a.txt", b"123")
        self.assertEqual(storage.size_of("u", "a.txt"), 3)

    def test_users_are_separate(self):
        storage.save_file("u", "a.txt", b"1")
        self.assertEqual(storage.list_files("v"), [])


if __name__ == "__main__":
    unittest.main()
