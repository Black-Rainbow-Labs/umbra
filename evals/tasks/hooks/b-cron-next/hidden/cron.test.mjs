import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { parseField, matches, nextRun } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "cron.js")).href);
const d = (s) => new Date(s);
const iso = (v) => (v ? v.toISOString() : v);
const sorted = (set) => [...set].sort((a, b) => a - b);

test("parseField: steps from a start, lists with ranges, edges", () => {
  assert.deepEqual(sorted(parseField("5/20", 0, 59)), [5, 25, 45]);
  assert.deepEqual(sorted(parseField("1-3,10,20-22/2", 0, 59)), [1, 2, 3, 10, 20, 22]);
  assert.deepEqual(sorted(parseField("0", 0, 59)), [0]);
  assert.deepEqual(sorted(parseField("*/7", 1, 31)), [1, 8, 15, 22, 29]);
  assert.deepEqual(sorted(parseField("7", 0, 7)), [7]);
});

test("parseField: errors", () => {
  for (const bad of ["", "1,", ",1", "1-", "-3", "1--3", "*/", "**", "1/0", "0", "x-3", "3-1", "32", "1.5"]) assert.throws(() => parseField(bad, 1, 31), `bad ${JSON.stringify(bad)}`);
  assert.throws(() => parseField("8", 0, 7));
});

test("matches: day of month and day of week combine with OR when both are restricted", () => {
  assert.equal(matches("0 0 13 * 5", d("2026-02-13T00:00:00Z")), true);
  assert.equal(matches("0 0 13 * 5", d("2026-02-20T00:00:00Z")), true);
  assert.equal(matches("0 0 13 * 5", d("2026-02-14T00:00:00Z")), false);
  assert.equal(matches("0 0 * * 5", d("2026-02-13T00:00:00Z")), true);
  assert.equal(matches("0 0 13 * *", d("2026-02-20T00:00:00Z")), false);
});

test("matches: Sunday is 0 and 7, seconds are ignored", () => {
  assert.equal(matches("0 0 * * 7", d("2026-03-08T00:00:59Z")), true);
  assert.equal(matches("0 0 * * 0", d("2026-03-08T00:00:00Z")), true);
  assert.equal(matches("0 0 * * 0", d("2026-03-09T00:00:00Z")), false);
  assert.equal(matches("*/10 */6 * * *", d("2026-03-08T12:40:00Z")), true);
  assert.equal(matches("*/10 */6 * * *", d("2026-03-08T13:40:00Z")), false);
});

test("matches and nextRun: field count errors", () => {
  for (const bad of ["", "* * * * * *", "* * *", "@daily"]) {
    assert.throws(() => matches(bad, d("2026-01-01T00:00:00Z")));
    assert.throws(() => nextRun(bad, d("2026-01-01T00:00:00Z")));
  }
});

test("nextRun: strictly after, seconds dropped, input not changed", () => {
  const from = d("2026-03-10T10:05:30.500Z");
  assert.equal(iso(nextRun("* * * * *", from)), "2026-03-10T10:06:00.000Z");
  assert.equal(from.toISOString(), "2026-03-10T10:05:30.500Z");
  assert.equal(iso(nextRun("5 10 * * *", d("2026-03-10T10:05:00Z"))), "2026-03-11T10:05:00.000Z");
  assert.equal(iso(nextRun("5 10 * * *", d("2026-03-10T10:04:59Z"))), "2026-03-10T10:05:00.000Z");
});

test("nextRun: month and year rollover", () => {
  assert.equal(iso(nextRun("0 0 1 1 *", d("2026-01-01T00:00:00Z"))), "2027-01-01T00:00:00.000Z");
  assert.equal(iso(nextRun("30 23 31 * *", d("2026-04-30T23:30:00Z"))), "2026-05-31T23:30:00.000Z");
  assert.equal(iso(nextRun("0 12 * 6 *", d("2026-06-30T12:00:00Z"))), "2027-06-01T12:00:00.000Z");
  assert.equal(iso(nextRun("0 0 29 2 *", d("2028-02-29T00:00:00Z"))), "2032-02-29T00:00:00.000Z");
});

test("nextRun: day of month OR day of week", () => {
  assert.equal(iso(nextRun("0 0 13 * 5", d("2026-02-01T00:00:00Z"))), "2026-02-06T00:00:00.000Z");
  assert.equal(iso(nextRun("0 0 13 * 5", d("2026-02-12T00:00:00Z"))), "2026-02-13T00:00:00.000Z");
  assert.equal(iso(nextRun("0 8 * * 1-5", d("2026-03-13T09:00:00Z"))), "2026-03-16T08:00:00.000Z");
});

test("nextRun: null after 8 years, and steps", () => {
  assert.equal(nextRun("0 0 30 2 *", d("2026-01-01T00:00:00Z")), null);
  assert.equal(iso(nextRun("*/20 3 * * *", d("2026-03-10T03:40:00Z"))), "2026-03-11T03:00:00.000Z");
  assert.equal(iso(nextRun("0 */8 * * *", d("2026-03-10T16:00:00Z"))), "2026-03-11T00:00:00.000Z");
});
