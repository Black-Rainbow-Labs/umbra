import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import support  # noqa: F401
from billing.invoice import format_total, render, total


class InvoiceTests(unittest.TestCase):
    def test_format_total_half_cent_rounds_up(self):
        self.assertEqual(format_total(0.125), "$0.13")
        self.assertEqual(format_total(2.675), "$2.68")

    def test_format_total_plain_amount(self):
        self.assertEqual(format_total(1234.5), "$1,234.50")

    def test_total_of_simple_invoice(self):
        invoice = {"tax_rate": 0.1, "lines": [{"name": "Binder", "qty": 2, "unit_price": 5.0}]}
        self.assertAlmostEqual(total(invoice), 11.0)

    def test_render_has_total_row(self):
        invoice = {"tax_rate": 0.0, "lines": [{"name": "Pen", "qty": 1, "unit_price": 2.0}]}
        self.assertIn("Total: $2.00", render(invoice))


if __name__ == "__main__":
    unittest.main()
