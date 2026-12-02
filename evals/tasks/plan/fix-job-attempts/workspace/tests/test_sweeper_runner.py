import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from support import failing_handler
from jobs import queue, runner, sweeper


class SweeperRunnerTests(unittest.TestCase):
    def test_sweep_leaves_young_jobs(self):
        jobs = [{"name": "a", "state": "pending", "attempts": 1}]
        self.assertEqual(sweeper.sweep(jobs), [])
        self.assertEqual(jobs[0]["state"], "pending")

    def test_sweep_marks_exhausted_jobs_dead(self):
        jobs = [{"name": "a", "state": "pending", "attempts": 5}]
        self.assertEqual(len(sweeper.sweep(jobs)), 1)
        self.assertEqual(jobs[0]["state"], "dead")

    def test_drain_runs_every_job(self):
        jobs = queue.JobQueue()
        jobs.add({"name": "a"})
        jobs.add({"name": "b"})
        calls = []
        finished = runner.drain(jobs, failing_handler(calls))
        self.assertEqual(len(finished), 2)
        self.assertEqual(len(calls), 10)


if __name__ == "__main__":
    unittest.main()
