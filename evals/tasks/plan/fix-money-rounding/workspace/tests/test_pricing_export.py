import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import support  # noqa: F401
from billing import api, export, pricing, taxreport


class PricingExportTests(unittest.TestCase):
    def test_discount_of_ten_percent(self):
        self.assertEqual(pricing.discounted_price(20.0, 10), 18.0)

    def test_bulk_price_breaks(self):
        self.assertEqual(pricing.bulk_price(2.0, 5), 10.0)
        self.assertEqual(pricing.bulk_price(2.0, 10), 18.0)

    def test_csv_of_exact_amounts(self):
        invoice = {"tax_rate": 0.0, "lines": [{"name": "Pen", "qty": 2, "unit_price": 1.5}]}
        self.assertEqual(export.to_csv(invoice), "name,amount\nPen,3.00\ntax,0.00\ntotal,3.00\n")

    def test_tax_report_exact_amounts(self):
        invoice = {"tax_rate": 0.1, "lines": [{"name": "Pen", "qty": 2, "unit_price": 5.0}]}
        self.assertEqual(taxreport.tax_by_rate([invoice]), {0.1: 1.0})
        self.assertEqual(taxreport.average_tax_by_rate([invoice, invoice]), {0.1: 1.0})

    def test_summary_strings(self):
        invoice = {"tax_rate": 0.1, "lines": [{"name": "Pen", "qty": 2, "unit_price": 5.0}]}
        self.assertEqual(api.invoice_summary(invoice), {"subtotal": "10.00", "tax": "1.00", "total": "11.00"})


if __name__ == "__main__":
    unittest.main()
