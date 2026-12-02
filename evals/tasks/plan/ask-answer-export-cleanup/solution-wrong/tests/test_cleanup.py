import os
import unittest

from exporter import audit
from helpers import fresh_folder, run

NOW = 1_800_000_000
DAY = 86400


def make(folder, name, age_days):
    path = os.path.join(folder, name)
    with open(path, "w") as handle:
        handle.write("x")
    os.utime(path, (NOW - age_days * DAY, NOW - age_days * DAY))


class CleanupTests(unittest.TestCase):
    def setUp(self):
        self.folder = fresh_folder()
        audit.ACTIONS.clear()

    def test_old_files_are_deleted_and_new_files_stay(self):
        make(self.folder, "old.csv", 19)
        make(self.folder, "new.csv", 1)
        code, out = run("cleanup", now=NOW)
        self.assertEqual(code, 0)
        self.assertFalse(os.path.exists(os.path.join(self.folder, "old.csv")))
        self.assertTrue(os.path.exists(os.path.join(self.folder, "new.csv")))
        self.assertIn("deleted 1 files", out)

    def test_dry_run_deletes_nothing(self):
        make(self.folder, "old.csv", 19)
        _, out = run("cleanup", "--dry-run", now=NOW)
        self.assertEqual(out.strip(), "would delete old.csv")
        self.assertTrue(os.path.exists(os.path.join(self.folder, "old.csv")))

    def test_deletions_are_audited(self):
        make(self.folder, "old.csv", 19)
        run("cleanup", now=NOW)
        self.assertEqual(audit.ACTIONS, [("delete", "old.csv")])


if __name__ == "__main__":
    unittest.main()
