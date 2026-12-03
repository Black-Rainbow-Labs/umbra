import test from "node:test";
import assert from "node:assert/strict";
import { parseField, matches, nextRun } from "../src/cron.js";

const d = (s) => new Date(s);

test("parseField expands stars, lists, ranges and steps", () => {
  assert.deepEqual([...parseField("*", 0, 4)], [0, 1, 2, 3, 4]);
  assert.deepEqual([...parseField("1,3,5", 0, 59)].sort((a, b) => a - b), [1, 3, 5]);
  assert.deepEqual([...parseField("2-4", 0, 59)], [2, 3, 4]);
  assert.deepEqual([...parseField("*/15", 0, 59)], [0, 15, 30, 45]);
  assert.deepEqual([...parseField("10-20/5", 0, 59)], [10, 15, 20]);
});

test("parseField rejects bad fields", () => {
  assert.throws(() => parseField("60", 0, 59));
  assert.throws(() => parseField("5-2", 0, 59));
  assert.throws(() => parseField("*/0", 0, 59));
  assert.throws(() => parseField("a", 0, 59));
});

test("matches checks every field", () => {
  assert.equal(matches("30 14 * * *", d("2026-03-10T14:30:45Z")), true);
  assert.equal(matches("30 14 * * *", d("2026-03-10T14:31:00Z")), false);
  assert.equal(matches("0 0 1 1 *", d("2027-01-01T00:00:00Z")), true);
  assert.equal(matches("0 9 * * 1-5", d("2026-03-09T09:00:00Z")), true);
  assert.equal(matches("0 9 * * 1-5", d("2026-03-08T09:00:00Z")), false);
});

test("nextRun finds the next minute", () => {
  assert.equal(nextRun("*/5 * * * *", d("2026-03-10T10:03:20Z")).toISOString(), "2026-03-10T10:05:00.000Z");
  assert.equal(nextRun("*/5 * * * *", d("2026-03-10T10:05:00Z")).toISOString(), "2026-03-10T10:10:00.000Z");
  assert.equal(nextRun("0 0 * * *", d("2026-12-31T23:59:59Z")).toISOString(), "2027-01-01T00:00:00.000Z");
});

test("nextRun handles weekdays and month rollover", () => {
  assert.equal(nextRun("0 9 * * 1", d("2026-03-10T10:00:00Z")).toISOString(), "2026-03-16T09:00:00.000Z");
  assert.equal(nextRun("0 0 1 * *", d("2026-01-31T12:00:00Z")).toISOString(), "2026-02-01T00:00:00.000Z");
});

test("nextRun finds a leap day and gives null for an impossible date", () => {
  assert.equal(nextRun("0 0 29 2 *", d("2026-03-01T00:00:00Z")).toISOString(), "2028-02-29T00:00:00.000Z");
  assert.equal(nextRun("0 0 31 4 *", d("2026-03-01T00:00:00Z")), null);
});

test("invalid expressions throw", () => {
  assert.throws(() => nextRun("* * * *", d("2026-01-01T00:00:00Z")));
  assert.throws(() => matches("61 * * * *", d("2026-01-01T00:00:00Z")));
});
