import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from jobs import api, queue, scheduler, status


class SchedulerStatusTests(unittest.TestCase):
    def test_requeue_pending_below_the_limit(self):
        self.assertEqual(scheduler.requeue({"attempts": 1})["state"], "pending")

    def test_requeue_dead_at_the_limit(self):
        self.assertEqual(scheduler.requeue({"attempts": 5})["state"], "dead")

    def test_status_text_of_five(self):
        self.assertEqual(status.describe({"name": "j", "state": "pending", "attempts": 2}), "j: pending (attempt 2 of 5)")

    def test_queue_hands_out_pending_jobs(self):
        jobs = queue.JobQueue()
        jobs.add({"name": "a", "state": "done"})
        jobs.add({"name": "b"})
        self.assertEqual(jobs.next_pending()["name"], "b")

    def test_job_view_has_the_job_name(self):
        self.assertEqual(api.job_view({"name": "j", "attempts": 1})["name"], "j")


if __name__ == "__main__":
    unittest.main()
