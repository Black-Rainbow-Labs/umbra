import unittest

from helpers import fresh_folder, run


class BasicTests(unittest.TestCase):
    def setUp(self):
        fresh_folder()

    def test_write_then_list(self):
        run("write", "a", "x,y")
        self.assertEqual(run("list")[1].split(), ["a.csv"])

    def test_show(self):
        run("write", "a", "x,y")
        self.assertEqual(run("show", "a")[1], "x,y")

    def test_rename(self):
        run("write", "a", "x")
        run("rename", "a", "b")
        self.assertEqual(run("list")[1].split(), ["b.csv"])


if __name__ == "__main__":
    unittest.main()
