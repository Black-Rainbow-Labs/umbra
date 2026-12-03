import unittest

from inventory import stock

ITEMS = [{"name": "bolt", "qty": 40}, {"name": "nut", "qty": 5}, {"name": "gear", "qty": 5}]


class StockTest(unittest.TestCase):
    def test_total(self):
        self.assertEqual(stock.total_quantity(ITEMS), 50)

    def test_find(self):
        self.assertEqual(stock.find_item(ITEMS, "nut")["qty"], 5)
        self.assertIsNone(stock.find_item(ITEMS, "cog"))


if __name__ == "__main__":
    unittest.main()
