import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../src/scheduler.mjs";

const at = (iso) => new Date(iso);

test.beforeEach(() => {
  s.resetState();
  s.setSleep(async () => {});
});

test("parseDuration and formatDuration round trip", () => {
  assert.equal(s.parseDuration("1h30m"), 5400000);
  assert.equal(s.formatDuration(5400000), "1h30m");
  assert.throws(() => s.parseDuration("soon"), { code: "BAD_DURATION" });
});

test("parseCron accepts lists, ranges, steps and names", () => {
  const cron = s.parseCron("*/20 9-11 * jan,feb mon-fri");
  assert.deepEqual([...cron.minute], [0, 20, 40]);
  assert.deepEqual([...cron.hour], [9, 10, 11]);
  assert.deepEqual([...cron.month], [1, 2]);
  assert.deepEqual([...cron.dow], [1, 2, 3, 4, 5]);
  assert.throws(() => s.parseCron("61 * * * *"), { code: "BAD_CRON" });
});

test("nextCronRun finds the next matching minute", () => {
  const cron = s.parseCron("30 2 * * *");
  assert.equal(s.nextCronRun(cron, at("2024-03-10T02:30:00Z")).toISOString(), "2024-03-11T02:30:00.000Z");
});

test("backoffDelay grows with the policy", () => {
  const policy = s.normalizeRetryPolicy({ attempts: 4, kind: "exponential", delayMs: 100 });
  assert.deepEqual([1, 2, 3].map((n) => s.backoffDelay(policy, n)), [100, 200, 400]);
});

test("DueQueue pops the earliest entry first", () => {
  const q = new s.DueQueue();
  q.push({ at: 5, name: "b" });
  q.push({ at: 1, name: "z" });
  q.push({ at: 5, name: "a" });
  assert.deepEqual([q.pop().name, q.pop().name, q.pop().name], ["z", "a", "b"]);
  assert.equal(q.pop(), undefined);
});

test("defineJob validates and registers", () => {
  s.setClock(() => at("2024-01-01T00:00:00Z").getTime());
  const job = s.defineJob({ name: "tick", schedule: "every 5m", handler: () => 1 });
  assert.equal(job.nextRunAt.toISOString(), "2024-01-01T00:05:00.000Z");
  assert.throws(() => s.defineJob({ name: "tick", schedule: "@daily", handler: () => 1 }), { code: "DUPLICATE_JOB" });
  assert.throws(() => s.getJob("nope"), { code: "UNKNOWN_JOB" });
});

test("runDue runs due jobs and retries failures", async () => {
  s.setClock(() => at("2024-01-01T00:00:00Z").getTime());
  let calls = 0;
  s.defineJob({ name: "flaky", schedule: "every 1m", retry: { attempts: 3, kind: "fixed", delayMs: 10 }, handler: () => { calls += 1; if (calls < 2) throw new Error("boom"); return "done"; } });
  const results = await s.runDue(at("2024-01-01T00:01:00Z"));
  assert.deepEqual(results.map((r) => [r.name, r.ok, r.attempts]), [["flaky", true, 2]]);
  assert.equal(s.getJob("flaky").nextRunAt.toISOString(), "2024-01-01T00:02:00.000Z");
});

test("events reach listeners", async () => {
  const seen = [];
  s.on("job:success", (e) => seen.push(e.name));
  s.defineJob({ name: "a", schedule: "@hourly", handler: () => 1 });
  await s.triggerJob("a");
  assert.deepEqual(seen, ["a"]);
});
