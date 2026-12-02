import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/scheduler.mjs";

const at = (iso) => new Date(iso);
const iso = (d) => d.toISOString();

test.beforeEach(() => {
  s.resetState();
  s.setSleep(async () => {});
  s.setClock(() => Date.UTC(2024, 0, 31, 23, 50));
});

test("durations: every unit, bad text and formatting", () => {
  assert.equal(s.parseDuration("250ms"), 250);
  assert.equal(s.parseDuration("1w2d"), 9 * 86400000);
  assert.equal(s.parseDuration(" 45s "), 45000);
  for (const bad of ["", "5", "m5", "1h 30m", "1x"]) assert.throws(() => s.parseDuration(bad), { code: "BAD_DURATION" }, bad);
  assert.equal(s.formatDuration(0), "0s");
  assert.equal(s.formatDuration(90061001), "1d1h1m1s1ms");
  assert.equal(s.parseInterval("every 90s"), 90000);
  assert.equal(s.parseInterval("0 * * * *"), null);
});

test("cron: lists, steps, names, aliases and errors", () => {
  assert.deepEqual([...s.parseCron("1,5,9 * * * *").minute], [1, 5, 9]);
  assert.deepEqual([...s.parseCron("10-40/15 * * * *").minute], [10, 25, 40]);
  assert.deepEqual([...s.parseCron("5/20 * * * *").minute], [5, 25, 45]);
  assert.deepEqual([...s.parseCron("0 0 * * sun,7").dow], [0]);
  assert.equal(s.parseCron("@weekly").source, "0 0 * * 0");
  assert.deepEqual([...s.parseCron("@hourly").minute], [0]);
  for (const bad of ["* * * *", "60 * * * *", "* 24 * * *", "* * 0 * *", "* * * 13 *", "*/0 * * * *", "5-1 * * * *", "x * * * *"]) {
    assert.throws(() => s.parseCron(bad), { code: "BAD_CRON" }, bad);
  }
});

test("cron: next run across month ends, leap days and day rules", () => {
  assert.equal(iso(s.nextCronRun(s.parseCron("*/15 2 * * mon"), s.now())), "2024-02-05T02:00:00.000Z");
  assert.equal(iso(s.nextCronRun(s.parseCron("0 0 29 2 *"), at("2024-03-01T00:00:00Z"))), "2028-02-29T00:00:00.000Z");
  assert.equal(s.nextCronRun(s.parseCron("0 0 31 2 *"), at("2024-03-01T00:00:00Z")), null);
  // when both day of month and day of week are given, either one is enough
  assert.equal(iso(s.nextCronRun(s.parseCron("0 12 15 * fri"), at("2024-03-01T00:00:00Z"))), "2024-03-01T12:00:00.000Z");
  assert.equal(iso(s.nextCronRun(s.parseCron("0 12 15 * *"), at("2024-03-16T00:00:00Z"))), "2024-04-15T12:00:00.000Z");
  assert.equal(s.cronMatches(s.parseCron("30 4 1 1 *"), at("2025-01-01T04:30:59Z")), true);
  assert.equal(s.cronMatches(s.parseCron("30 4 1 1 *"), at("2025-01-01T04:31:00Z")), false);
});

test("cron: several runs and descriptions", () => {
  const runs = s.nextCronRuns(s.parseCron("0 0 29 2 *"), s.now(), 2).map(iso);
  assert.deepEqual(runs, ["2024-02-29T00:00:00.000Z", "2028-02-29T00:00:00.000Z"]);
  assert.equal(s.describeCron(s.parseCron("* * * * *")), "every minute");
  assert.equal(s.describeCron(s.parseCron("*/15 * * * *")), "every 15 minutes");
  assert.equal(s.describeCron(s.parseCron("5 * * * *")), "every hour at minute 5");
  assert.equal(s.describeCron(s.parseCron("30 2 * * *")), "at 02:30");
  assert.equal(s.describeCron(s.parseCron("0,30 1,2 * * *")), "0,30 1,2 * * *");
});

test("retry policies: defaults, validation and delays", () => {
  assert.deepEqual(s.normalizeRetryPolicy(), { attempts: 1, kind: "none", delayMs: 1000, maxDelayMs: 300000, retryOn: null });
  assert.equal(s.normalizeRetryPolicy({ delayMs: "2s", maxDelayMs: "1m" }).maxDelayMs, 60000);
  for (const bad of [{ attempts: 0 }, { attempts: 1.5 }, { kind: "random" }]) assert.throws(() => s.normalizeRetryPolicy(bad), { code: "BAD_RETRY" });
  const linear = s.normalizeRetryPolicy({ attempts: 5, kind: "linear", delayMs: 100 });
  assert.deepEqual([1, 2, 3].map((n) => s.backoffDelay(linear, n)), [100, 200, 300]);
  const capped = s.normalizeRetryPolicy({ attempts: 9, kind: "exponential", delayMs: 1000, maxDelayMs: 5000 });
  assert.deepEqual([1, 2, 3, 4].map((n) => s.backoffDelay(capped, n)), [1000, 2000, 4000, 5000]);
  assert.equal(s.backoffDelay(s.normalizeRetryPolicy(), 1), 0);
  assert.deepEqual(s.describeBackoff(capped).slice(0, 4), ["1s", "2s", "4s", "5s"]);
});

test("retry policies: jitter is repeatable after a reset", () => {
  const policy = s.normalizeRetryPolicy({ attempts: 5, kind: "jitter", delayMs: 1000 });
  const first = [1, 2, 3].map((n) => s.backoffDelay(policy, n));
  s.resetState();
  assert.deepEqual([1, 2, 3].map((n) => s.backoffDelay(policy, n)), first);
  first.forEach((delay, i) => assert.ok(delay >= 500 * 2 ** i && delay <= 1000 * 2 ** i, String(delay)));
});

test("retry policies: shouldRetry honors attempts and retryOn", () => {
  const plain = s.normalizeRetryPolicy({ attempts: 3 });
  assert.deepEqual([1, 2, 3].map((n) => s.shouldRetry(plain, n, new Error("x"))), [true, true, false]);
  const picky = s.normalizeRetryPolicy({ attempts: 3, retryOn: (e) => e.message === "again" });
  assert.equal(s.shouldRetry(picky, 1, new Error("again")), true);
  assert.equal(s.shouldRetry(picky, 1, new Error("fatal")), false);
});

test("DueQueue keeps order for many entries", () => {
  const q = new s.DueQueue();
  const times = [9, 3, 7, 1, 8, 2, 6, 4, 5, 0];
  times.forEach((t) => q.push({ at: t, name: `n${t}` }));
  assert.equal(q.size, 10);
  assert.equal(q.peek().at, 0);
  const order = [];
  while (q.size) order.push(q.pop().at);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("jobs: definition rules and registry operations", () => {
  const job = s.defineJob({ name: "a", schedule: "0 0 * * *", handler: () => 1, tags: ["x"], timeoutMs: "2s" });
  assert.equal(job.id, 1);
  assert.equal(job.timeoutMs, 2000);
  assert.equal(iso(job.nextRunAt), "2024-02-01T00:00:00.000Z");
  s.defineJob({ name: "b", schedule: "every 10m", handler: () => 1 });
  assert.deepEqual(s.listJobs().map((j) => j.name), ["a", "b"]);
  assert.deepEqual(s.listJobs("x").map((j) => j.name), ["a"]);
  assert.throws(() => s.defineJob({ schedule: "@daily", handler: () => 1 }), { code: "BAD_JOB" });
  assert.throws(() => s.defineJob({ name: "c", schedule: "@daily" }), { code: "BAD_JOB" });
  assert.throws(() => s.defineJob({ name: "c", schedule: "never", handler: () => 1 }), { code: "BAD_CRON" });
  s.pauseJob("b");
  assert.equal(s.getJob("b").paused, true);
  s.removeJob("a");
  assert.throws(() => s.removeJob("a"), { code: "UNKNOWN_JOB" });
  assert.equal(s.describeJobSchedule("b"), "every 10m");
  assert.equal(s.describeJobBackoff("b"), "no retries");
});

test("jobs: due names are ordered by due time then name", () => {
  s.defineJob({ name: "late", schedule: "every 30m", handler: () => 1 });
  s.defineJob({ name: "zeta", schedule: "every 10m", handler: () => 1 });
  s.defineJob({ name: "alpha", schedule: "every 10m", handler: () => 1 });
  s.defineJob({ name: "off", schedule: "every 5m", handler: () => 1 });
  s.pauseJob("off");
  assert.deepEqual(s.dueJobNames(at("2024-02-01T00:30:00Z")), ["alpha", "zeta", "late"]);
  assert.deepEqual(s.dueJobNames(at("2024-01-31T23:59:00Z")), []);
});

test("running: retries, delays and results", async () => {
  const waits = [];
  s.setSleep(async (ms) => waits.push(ms));
  let calls = 0;
  s.defineJob({ name: "flaky", schedule: "every 1m", retry: { attempts: 4, kind: "exponential", delayMs: "1s" }, handler: ({ attempt }) => { calls += 1; if (attempt < 3) throw new Error(`fail ${attempt}`); return `ok ${attempt}`; } });
  const results = await s.runDue(at("2024-01-31T23:55:00Z"));
  assert.deepEqual(results, [{ name: "flaky", ok: true, attempts: 3, result: "ok 3" }]);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(iso(s.getJob("flaky").nextRunAt), "2024-01-31T23:56:00.000Z");
  assert.equal(s.getJob("flaky").runs, 1);
  assert.equal(s.getJob("flaky").lastError, null);
});

test("running: failure after the last attempt and timeouts", async () => {
  s.defineJob({ name: "bad", schedule: "every 1m", retry: { attempts: 2, kind: "fixed", delayMs: 1 }, handler: () => { throw new Error("always"); } });
  s.defineJob({ name: "slow", schedule: "every 1m", timeoutMs: 20, handler: () => new Promise(() => {}) });
  const results = await s.runDue(at("2024-01-31T23:55:00Z"));
  assert.deepEqual(results.map((r) => [r.name, r.ok, r.attempts]), [["bad", false, 2], ["slow", false, 1]]);
  assert.equal(results[1].error, "job slow timed out after 20ms");
  assert.equal(s.getJob("bad").lastError, "always");
});

test("running: triggerJob ignores the schedule, paused jobs are skipped by runDue", async () => {
  s.defineJob({ name: "t", schedule: "@daily", handler: () => "x" });
  const before = s.getJob("t").nextRunAt;
  assert.equal((await s.triggerJob("t")).result, "x");
  assert.equal(s.getJob("t").nextRunAt, before);
  s.pauseJob("t");
  assert.deepEqual(await s.runDue(at("2030-01-01T00:00:00Z")), []);
  s.resumeJob("t");
  assert.equal(s.getJob("t").paused, false);
  assert.equal(iso(s.getJob("t").nextRunAt), "2024-02-01T00:00:00.000Z");
});

test("events: on, once, off and failing listeners", async () => {
  const seen = [];
  const keep = (e) => seen.push(["keep", e.name]);
  const off = s.on("job:start", keep);
  s.once("job:start", (e) => seen.push(["once", e.name]));
  s.on("job:start", () => { throw new Error("listener failure"); });
  s.on("job:success", (e) => seen.push(["ok", e.name, e.attempt]));
  assert.equal(s.listenerCount("job:start"), 3);
  s.defineJob({ name: "e", schedule: "@daily", handler: () => 1 });
  await s.triggerJob("e");
  await s.triggerJob("e");
  assert.deepEqual(seen, [["keep", "e"], ["once", "e"], ["ok", "e", 1], ["keep", "e"], ["ok", "e", 1]]);
  off();
  s.off("job:success", () => {});
  assert.equal(s.listenerCount("job:start"), 1);
});

test("reports: summaries, the table and the forecast", () => {
  s.defineJob({ name: "daily", schedule: "0 6 * * *", handler: () => 1, tags: ["ops"] });
  s.defineJob({ name: "frequent", schedule: "every 6h", handler: () => 1 });
  s.pauseJob("frequent");
  assert.deepEqual(s.summarizeJob(s.getJob("daily")), { name: "daily", schedule: "0 6 * * *", paused: false, runs: 0, nextRunAt: "2024-02-01T06:00:00.000Z", lastError: null, tags: ["ops"] });
  assert.equal(s.formatJobTable(), [
    "name      schedule   next run                  runs  state",
    "--------  ---------  ------------------------  ----  ------",
    "daily     0 6 * * *  2024-02-01T06:00:00.000Z  0     ok",
    "frequent  every 6h   2024-02-01T05:50:00.000Z  0     paused",
  ].join("\n"));
  s.resumeJob("frequent");
  const plan = s.forecast(at("2024-02-01T00:00:00Z"), at("2024-02-01T13:00:00Z"));
  assert.deepEqual(plan.map((e) => `${e.name}@${iso(e.at).slice(11, 16)}`), ["daily@06:00", "frequent@06:00", "frequent@12:00"]);
});

test("jobs: nextRunsOfJob starts with the scheduled run and follows the schedule", () => {
  s.defineJob({ name: "daily", schedule: "0 6 * * *", handler: () => 1 });
  s.defineJob({ name: "often", schedule: "every 10m", handler: () => 1 });
  assert.deepEqual(s.nextRunsOfJob("daily", 3).map(iso), ["2024-02-01T06:00:00.000Z", "2024-02-02T06:00:00.000Z", "2024-02-03T06:00:00.000Z"]);
  assert.deepEqual(s.nextRunsOfJob("often", 3).map(iso), ["2024-02-01T00:00:00.000Z", "2024-02-01T00:10:00.000Z", "2024-02-01T00:20:00.000Z"]);
  assert.deepEqual(s.nextRunsOfJob("often", 0), []);
  assert.throws(() => s.nextRunsOfJob("nope", 1), { code: "UNKNOWN_JOB" });
});
