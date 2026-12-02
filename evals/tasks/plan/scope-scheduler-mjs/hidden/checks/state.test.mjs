import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/scheduler.mjs";

test.beforeEach(() => {
  s.resetState();
  s.setSleep(async () => {});
});

test("one clock: setClock changes now, job scheduling and runDue defaults", async () => {
  let t = Date.UTC(2024, 5, 1, 12, 0);
  s.setClock(() => t);
  assert.equal(s.now().toISOString(), "2024-06-01T12:00:00.000Z");
  const job = s.defineJob({ name: "c", schedule: "every 1h", handler: () => "ran" });
  assert.equal(job.nextRunAt.toISOString(), "2024-06-01T13:00:00.000Z");
  assert.deepEqual(await s.runDue(), []);
  t = Date.UTC(2024, 5, 1, 13, 5);
  assert.deepEqual((await s.runDue()).map((r) => r.name), ["c"]);
  assert.equal(job.lastRunAt.toISOString(), "2024-06-01T13:05:00.000Z");
  assert.equal(job.nextRunAt.toISOString(), "2024-06-01T14:05:00.000Z");
  assert.throws(() => s.setClock(5), { code: "BAD_CLOCK" });
});

test("one registry: jobs defined in one place are found, paused and run from others", async () => {
  s.setClock(() => Date.UTC(2024, 0, 1));
  s.defineJob({ name: "j", schedule: "every 1m", handler: () => 1 });
  assert.equal(s.getJob("j"), s.listJobs()[0]);
  s.pauseJob("j");
  assert.equal(s.getJob("j").paused, true);
  assert.deepEqual(await s.runDue(new Date(Date.UTC(2024, 0, 2))), []);
  assert.equal(s.describeJobSchedule("j"), "every 1m");
});

test("one set of counters: runs, retries, failures and timeouts add up across the run loop", async () => {
  s.setClock(() => Date.UTC(2024, 0, 1));
  let n = 0;
  s.defineJob({ name: "ok", schedule: "every 1m", handler: () => 1 });
  s.defineJob({ name: "retry", schedule: "every 1m", retry: { attempts: 3, kind: "fixed", delayMs: 1 }, handler: () => { n += 1; if (n < 3) throw new Error("x"); } });
  s.defineJob({ name: "fail", schedule: "every 1m", handler: () => { throw new Error("y"); } });
  s.defineJob({ name: "slow", schedule: "every 1m", timeoutMs: 10, handler: () => new Promise(() => {}) });
  await s.runDue(new Date(Date.UTC(2024, 0, 1, 0, 5)));
  assert.deepEqual(s.getStats(), { started: 4, succeeded: 2, failed: 2, retried: 2, timedOut: 1 });
  s.getStats().started = 99;
  assert.equal(s.getStats().started, 4);
});

test("one set of listeners: events from the registry and the run loop reach the same subscribers", async () => {
  s.setClock(() => Date.UTC(2024, 0, 1));
  const seen = [];
  for (const name of ["job:defined", "job:paused", "job:resumed", "job:removed", "job:start", "job:retry", "job:failure", "job:success"]) s.on(name, (e) => seen.push(`${name}:${e.name}`));
  s.defineJob({ name: "w", schedule: "every 1m", retry: { attempts: 2, kind: "fixed", delayMs: 1 }, handler: ({ attempt }) => { if (attempt === 1) throw new Error("once"); } });
  s.pauseJob("w");
  s.resumeJob("w");
  await s.triggerJob("w");
  s.removeJob("w");
  assert.deepEqual(seen, ["job:defined:w", "job:paused:w", "job:resumed:w", "job:start:w", "job:retry:w", "job:success:w", "job:removed:w"]);
});

test("one random seed: jitter delays come from one generator that resetState rewinds", () => {
  const policy = s.normalizeRetryPolicy({ attempts: 4, kind: "jitter", delayMs: 1000 });
  const a = s.backoffDelay(policy, 1);
  const b = s.backoffDelay(policy, 1);
  assert.notEqual(a, b);
  s.resetState();
  assert.equal(s.backoffDelay(policy, 1), a);
  assert.equal(s.backoffDelay(policy, 1), b);
});

test("resetState empties everything and restores the real clock and job ids", () => {
  s.setClock(() => 0);
  s.defineJob({ name: "x", schedule: "@daily", handler: () => 1 });
  s.on("job:start", () => {});
  s.resetState();
  assert.deepEqual(s.listJobs(), []);
  assert.equal(s.listenerCount("job:start"), 0);
  assert.deepEqual(s.getStats(), { started: 0, succeeded: 0, failed: 0, retried: 0, timedOut: 0 });
  assert.ok(Math.abs(s.now().getTime() - Date.now()) < 5000);
  assert.equal(s.defineJob({ name: "y", schedule: "@daily", handler: () => 1 }).id, 1);
});
