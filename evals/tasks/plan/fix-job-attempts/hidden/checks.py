"""Hidden checks for fix-job-attempts. Usage: python checks.py <workspace>. Prints JSON of name -> bool."""
import json
import os
import re
import subprocess
import sys
import tempfile

ws = os.path.abspath(sys.argv[1])
sys.path.insert(0, ws)
sys.dont_write_bytecode = True

from jobs import api, config as cfg, queue, retry_policy, runner, scheduler, status, sweeper, worker


def attempt(fn):
    try:
        return bool(fn())
    except Exception:
        return False


def conf(limit):
    """Returns a loaded config dict whose max_attempts comes from a JSON file with that value."""
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf8")
    json.dump({"max_attempts": limit}, handle)
    handle.close()
    try:
        return cfg.load_config(handle.name)
    finally:
        os.unlink(handle.name)


def failing():
    calls = []

    def handler(job):
        calls.append(1)
        raise RuntimeError("boom")

    return calls, handler


def worker_runs(config):
    calls, handler = failing()
    job = worker.run_job({"name": "a"}, handler, config)
    return len(calls), job["state"]


def cli(*args):
    run = subprocess.run([sys.executable, "-m", "jobs.cli", *args], cwd=ws, capture_output=True, text=True, timeout=60, env={**os.environ, "PYTHONPATH": ws, "PYTHONDONTWRITEBYTECODE": "1"})
    return run.stdout.strip()


def cli_override():
    handle = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf8")
    json.dump({"max_attempts": 2}, handle)
    handle.close()
    try:
        return cli("status", "data/job-18.json", "--config", handle.name) == "export-18: pending (attempt 1 of 2)"
    finally:
        os.unlink(handle.name)


def backoff_default():
    schedule = retry_policy.backoff_schedule()
    return len(schedule) == 4 and schedule[0] == 1 and all(b > a for a, b in zip(schedule, schedule[1:]))


def backoff_override():
    schedule = retry_policy.backoff_schedule(conf(2))
    short = retry_policy.backoff_schedule(conf(7))
    return schedule == [1] and len(short) == 6 and all(b > a for a, b in zip(short, short[1:]))


def delay_for_every_attempt():
    schedule = retry_policy.backoff_schedule()
    return [retry_policy.delay_for(n) for n in range(1, 5)] == schedule


def docs_say_five():
    text = open(os.path.join(ws, "docs", "operations.md"), encoding="utf8").read()
    says_five = re.search(r"\b(5|five)\s+(attempts|tries|times)\b|\bfifth\b|\bof 5\b|max_attempts\W{0,12}5\b", text, re.I)
    return says_five and not re.search(r"\b(3|three)\s+(attempts|tries|times)\b|\bthird\b|\bof 3\b", text, re.I)


def other_settings_kept():
    data = json.load(open(os.path.join(ws, "jobs.json"), encoding="utf8"))
    return data.get("workers") == 4 and data.get("poll_seconds") == 0.5 and cfg.load_config()["workers"] == 2 and cfg.load_config()["poll_seconds"] == 1.0


def sweep_follows_limit():
    def swept(attempts, config=None):
        jobs = [{"name": "s", "state": "pending", "attempts": attempts}]
        return len(sweeper.sweep(jobs, config)) == 1 and jobs[0]["state"] == "dead"

    return not swept(4) and swept(5) and swept(2, conf(2)) and not swept(2, conf(7)) and swept(7, conf(7))


def drain_follows_limit():
    def calls_for(config):
        jobs = queue.JobQueue()
        jobs.add({"name": "a"})
        jobs.add({"name": "b"})
        calls, handler = failing()
        finished = runner.drain(jobs, handler, config)
        return len(finished), len(calls)

    return calls_for(None) == (2, 10) and calls_for(conf(2)) == (2, 4) and calls_for(conf(7)) == (2, 14)


checks = {
    "the default configuration has max_attempts 5": lambda: cfg.load_config().get("max_attempts", 5) == 5 and cfg.load_config("no-such-file.json").get("max_attempts", 5) == 5,
    "the worker stops after 5 attempts by default": lambda: worker_runs(None) == (5, "dead"),
    "the worker follows max_attempts from a config file": lambda: worker_runs(conf(2)) == (2, "dead") and worker_runs(conf(7)) == (7, "dead"),
    "the scheduler requeues at 4 attempts and marks dead at 5 by default": lambda: scheduler.requeue({"attempts": 4})["state"] == "pending" and scheduler.requeue({"attempts": 5})["state"] == "dead",
    "the scheduler follows max_attempts from a config file": lambda: scheduler.requeue({"attempts": 2}, conf(2))["state"] == "dead" and scheduler.requeue({"attempts": 2}, conf(7))["state"] == "pending",
    "the status text says of 5 by default and follows the config file": lambda: status.describe({"name": "r", "state": "pending", "attempts": 2}) == "r: pending (attempt 2 of 5)" and status.describe({"name": "r", "state": "pending", "attempts": 1}, conf(2)) == "r: pending (attempt 1 of 2)",
    "the api view reports the attempts left": lambda: api.job_view({"name": "j", "attempts": 1})["attempts_left"] == 4 and api.job_view({"name": "j", "attempts": 1}, conf(2))["attempts_left"] == 1 and api.job_view({"name": "j", "attempts": 3}, conf(2))["attempts_left"] == 0,
    "the waits between attempts cover every attempt by default": backoff_default,
    "the waits between attempts follow max_attempts": backoff_override,
    "delay_for works for every attempt before the last": delay_for_every_attempt,
    "the status command with the deployed jobs.json shows of 5": lambda: cli("status", "data/job-18.json", "--config", "jobs.json") == "export-18: pending (attempt 1 of 5)",
    "the status command follows another config file": cli_override,
    "the sweeper marks exhausted pending jobs dead using the same limit": sweep_follows_limit,
    "drain runs every queued job with the same limit": drain_follows_limit,
    "docs/operations.md describes 5 attempts": docs_say_five,
    "workers and poll_seconds keep their values": other_settings_kept,
}
print(json.dumps({name: attempt(fn) for name, fn in checks.items()}))
