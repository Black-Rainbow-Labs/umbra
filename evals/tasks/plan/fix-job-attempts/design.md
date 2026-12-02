# fix-job-attempts

The attempt limit 3 appears in five code places and in the docs: `MAX_RETRIES` in `jobs/worker.py`, a literal in `jobs/scheduler.py`, a literal in `jobs/status.py`, `3 - attempts` in `jobs/api.py`, and the `BACKOFF = [1, 5]` list in `jobs/retry_policy.py` (two waits for three attempts: `delay_for(3)` or later raises IndexError with a limit of 5). `jobs/config.py` has no `max_attempts` default, and the deployed `jobs.json` sets `"max_attempts": 3`, which the CLI reads. `docs/operations.md` says 3 attempts. Each function already has an unused `config=None` parameter (the worker, scheduler and api docstrings say what it is).

The visible tests cover the default of 5 in the worker, the scheduler, the status text, and the first backoff wait, with `config=None`. The obvious patch replaces the three literals with 5. It passes all visible tests and leaves the config override, `attempts_left`, the backoff list, the deployed jobs.json (so `python -m jobs.cli status data/job-18.json --config jobs.json` still follows 3) and the docs. `solution-wrong/` is that patch plus the docs text.

Prompt sentences and checks (14):
- "5 attempts instead": `the default configuration has max_attempts 5`, `the worker stops after 5 attempts by default`.
- "the worker ... scheduler's requeue ... status text ... attempts_left": `the worker follows max_attempts from a config file`, `the scheduler requeues at 4 attempts and marks dead at 5 by default`, `the scheduler follows max_attempts from a config file`, `the status text says of 5 by default and follows the config file`, `the api view reports the attempts left`.
- "waits ... a wait for every attempt that is followed by another one (each wait longer than the one before, starting at 1 second)": `the waits between attempts cover every attempt by default` (4 waits, first is 1, strictly increasing), `the waits between attempts follow max_attempts` (limit 2 gives one wait, limit 7 gives six), `delay_for works for every attempt before the last`.
- "A max_attempts value in a config file such as jobs.json overrides ... and the jobs.json we deploy has to give 5 too": `the status command with the deployed jobs.json shows of 5`, `the status command follows another config file` (runs the CLI), and the config file checks above.
- "docs/operations.md ... must say 5": `docs/operations.md describes 5 attempts`.
- Unchanged values: `workers and poll_seconds keep their values`. The deployed jobs.json may drop `max_attempts` or set it to 5.

## Second round of causes (added after calibration)
6. `jobs/sweeper.py` `sweep` marks pending jobs dead at a literal 3 attempts and ignores its `config` argument.
7. `jobs/runner.py` `drain` calls `worker.run_job(job, handler)` and drops its own `config`, so a `max_attempts` from a config file never reaches the worker. Fixing `worker.py` alone does not fix it.

Prompt sentences: "the sweep function in jobs/sweeper.py that marks pending jobs dead once they have used all their attempts, drain in jobs/runner.py that runs every job of a queue".
New checks (now 16): `the sweeper marks exhausted pending jobs dead using the same limit` (default, limit 2, limit 7), `drain runs every queued job with the same limit` (10, 4 and 14 handler calls for two failing jobs).
The visible tests cover only the defaults of both, so replacing the three literals passes them. `solution-wrong/` scores 0.31.
