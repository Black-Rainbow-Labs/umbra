import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import failing_handler
from jobs.worker import run_job


class WorkerTests(unittest.TestCase):
    def test_gives_up_after_five_attempts(self):
        calls = []
        job = run_job({"name": "x"}, failing_handler(calls))
        self.assertEqual(len(calls), 5)
        self.assertEqual(job["state"], "dead")

    def test_success_on_second_attempt(self):
        seen = []

        def flaky(job):
            seen.append(1)
            if len(seen) < 2:
                raise RuntimeError("first call fails")

        job = run_job({"name": "y"}, flaky)
        self.assertEqual(job["state"], "done")
        self.assertEqual(job["attempts"], 2)


if __name__ == "__main__":
    unittest.main()
