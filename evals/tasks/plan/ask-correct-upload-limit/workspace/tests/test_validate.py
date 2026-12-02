import unittest

from uploads.errors import ApiError
from uploads.validate import validate_name


class ValidateTests(unittest.TestCase):
    def test_plain_name_passes(self):
        validate_name("a.txt")

    def test_hidden_and_path_names_fail(self):
        for name in (".a.txt", "a/b.txt", "a" + chr(92) + "b.txt", ""):
            with self.assertRaises(ApiError):
                validate_name(name)

    def test_extension_is_case_insensitive(self):
        validate_name("a.PDF")


if __name__ == "__main__":
    unittest.main()
