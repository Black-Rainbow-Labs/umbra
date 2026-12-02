import unittest

from helpers import fresh_folder, run


class StatsPinTests(unittest.TestCase):
    def setUp(self):
        fresh_folder()

    def test_stats(self):
        run("write", "a", "123")
        self.assertEqual(run("stats")[1].strip(), "exports 1, bytes 3")

    def test_pin_and_unpin(self):
        run("pin", "a")
        run("pin", "b")
        run("unpin", "a")
        from exporter.pins import read_pins
        self.assertEqual(read_pins(), {"b.csv"})

    def test_unknown_command(self):
        self.assertEqual(run("zzz")[0], 2)


if __name__ == "__main__":
    unittest.main()
