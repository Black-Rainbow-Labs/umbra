# Operations

## Retries

A job that fails is tried again until it has had 5 attempts. The limit is `max_attempts` in
jobs.json. After the last failed attempt the job is marked `dead` and is not tried again. Between
attempts the runner waits 1 second after the first attempt, then 5, 25 and 125 seconds (see
`jobs/retry_policy.py`).

## Status

`python -m jobs.cli status data/job-17.json` prints a line such as:

    report-17: pending (attempt 2 of 5)
