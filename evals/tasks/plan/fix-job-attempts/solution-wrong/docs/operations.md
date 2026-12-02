# Operations

## Retries

A job that fails is tried again until it has had 5 attempts. After the third failed attempt the
job is marked `dead` and is not tried again. Between attempts the runner waits 1 second after the
first attempt and 5 seconds after the second (see `jobs/retry_policy.py`).

## Status

`python -m jobs.cli status data/job-17.json` prints a line such as:

    report-17: pending (attempt 2 of 3)
