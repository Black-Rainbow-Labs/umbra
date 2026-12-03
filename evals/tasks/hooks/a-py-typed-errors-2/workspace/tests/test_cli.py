import unittest

from billing.cli import main
from billing.invoice import new_invoice


class CliTest(unittest.TestCase):
    def test_add_and_total(self):
        invoice = new_invoice("acme")
        self.assertEqual(main(["add", "A1", "2", "500"], invoice), (0, "added A1"))
        self.assertEqual(main(["total"], invoice), (0, "1000"))
        self.assertEqual(main(["total", "EUR"], invoice), (0, "900"))

    def test_errors_exit_2(self):
        invoice = new_invoice("acme")
        self.assertEqual(main(["add", "A1", "0", "500"], invoice)[0], 2)
        self.assertEqual(main(["remove", "nope"], invoice)[0], 2)
        self.assertEqual(main(["total", "XXX"], invoice)[0], 2)
        code, text = main(["add", "A1", "many", "500"], invoice)
        self.assertEqual(code, 2)
        self.assertTrue(text.startswith("error: "))

    def test_closed_invoice(self):
        invoice = new_invoice("acme")
        main(["close"], invoice)
        self.assertEqual(main(["add", "A1", "1", "5"], invoice), (2, "error: invoice is closed"))


if __name__ == "__main__":
    unittest.main()
