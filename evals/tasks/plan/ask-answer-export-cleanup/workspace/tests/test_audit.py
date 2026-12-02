import os
import unittest

from exporter import audit
from helpers import fresh_folder


class AuditTests(unittest.TestCase):
    def test_record_appends_to_the_log_and_the_list(self):
        folder = fresh_folder()
        audit.ACTIONS.clear()
        audit.record("delete", os.path.join(folder, "a.csv"))
        self.assertEqual(audit.ACTIONS, [("delete", "a.csv")])
        with open(os.path.join(folder, "audit.log")) as handle:
            self.assertEqual(handle.read(), "delete a.csv\n")

    def test_two_records_make_two_lines(self):
        folder = fresh_folder()
        audit.record("delete", "a.csv")
        audit.record("delete", "b.csv")
        with open(os.path.join(folder, "audit.log")) as handle:
            self.assertEqual(len(handle.readlines()), 2)

    def test_record_uses_the_base_name(self):
        folder = fresh_folder()
        audit.ACTIONS.clear()
        audit.record("delete", os.path.join(folder, "sub", "c.csv"))
        self.assertEqual(audit.ACTIONS[0][1], "c.csv")


if __name__ == "__main__":
    unittest.main()
