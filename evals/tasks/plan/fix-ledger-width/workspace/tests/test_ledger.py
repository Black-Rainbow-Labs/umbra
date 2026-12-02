import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import round_trip
from ledger import layout, report, validate, writer


class LedgerTests(unittest.TestCase):
    def test_round_trip_small_amount(self):
        records = [{"date": "2024-01-05", "account": "cash", "memo": "coffee", "amount": 4.5}]
        self.assertEqual(round_trip(records), records)

    def test_round_trip_large_amount(self):
        records = [{"date": "2024-02-01", "account": "equipment", "memo": "server rack", "amount": 125000.0}]
        self.assertEqual(round_trip(records), records)

    def test_all_lines_have_the_record_width(self):
        record = {"date": "2024-01-05", "account": "cash", "memo": "coffee", "amount": 4.5}
        self.assertEqual(len(writer.format_record(record)), layout.record_width())

    def test_statement_of_small_amounts(self):
        records = [{"date": "2024-01-05", "account": "cash", "memo": "m", "amount": 4.5}]
        self.assertEqual(report.statement(records).splitlines()[0], "2024-01-05  cash               4.50")

    def test_validate_rejects_a_bad_date(self):
        with self.assertRaises(ValueError):
            validate.validate_record({"date": "05/01/2024", "account": "cash", "memo": "", "amount": 1.0})


if __name__ == "__main__":
    unittest.main()
