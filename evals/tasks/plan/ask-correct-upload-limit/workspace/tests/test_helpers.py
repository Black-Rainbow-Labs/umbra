import unittest

from uploads.hashing import content_hash
from uploads.mime import guess
from uploads.names import thumb_name


class HelperTests(unittest.TestCase):
    def test_guess(self):
        self.assertEqual(guess("a.PNG"), "image/png")
        self.assertEqual(guess("a.zip"), "application/octet-stream")

    def test_hash(self):
        self.assertEqual(content_hash(b""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")

    def test_thumb_name(self):
        self.assertEqual(thumb_name("photo.png"), "photo.thumb.png")


if __name__ == "__main__":
    unittest.main()
