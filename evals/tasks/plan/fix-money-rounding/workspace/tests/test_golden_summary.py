import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

import support  # noqa: F401
from billing import invoice, orders, summary


class GoldenSummaryTests(unittest.TestCase):
    def test_invoice_1042_matches_the_fixture(self):
        text = invoice.render(orders.load_order(os.path.join(os.path.dirname(HERE), "data", "orders", "1042.json")))
        expected = open(os.path.join(HERE, "fixtures", "invoice_1042.txt"), encoding="utf8").read()
        self.assertEqual(text + "\n", expected)

    def test_summary_of_exact_amounts(self):
        one = {"tax_rate": 0.0, "lines": [{"name": "A", "qty": 1, "unit_price": 10.0}]}
        two = {"tax_rate": 0.0, "lines": [{"name": "B", "qty": 1, "unit_price": 20.0}]}
        self.assertEqual(summary.summarize([one, two]), {"orders": 2, "grand_total": 30.0, "average": 15.0})

    def test_summary_of_nothing(self):
        self.assertEqual(summary.summarize([])["orders"], 0)


if __name__ == "__main__":
    unittest.main()
