import unittest

from billing.invoice import add_line, new_invoice, total_cents


class InvoiceTest(unittest.TestCase):
    def test_lines_merge_by_sku(self):
        invoice = new_invoice("acme")
        add_line(invoice, "A1", 2, 500)
        add_line(invoice, "A1", 1, 500)
        self.assertEqual(len(invoice["lines"]), 1)
        self.assertEqual(total_cents(invoice), 1500)


if __name__ == "__main__":
    unittest.main()
