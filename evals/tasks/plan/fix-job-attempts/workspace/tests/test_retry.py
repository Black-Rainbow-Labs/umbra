import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from jobs import retry_policy


class RetryTests(unittest.TestCase):
    def test_first_delay(self):
        self.assertEqual(retry_policy.delay_for(1), 1)

    def test_schedule_starts_with_the_first_delay(self):
        self.assertEqual(retry_policy.backoff_schedule()[0], 1)


if __name__ == "__main__":
    unittest.main()
