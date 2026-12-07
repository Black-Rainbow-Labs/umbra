import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { occurrences } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "recurrence.js")).href);

test("daily rules with an interval", () => {
  assert.deepEqual(occurrences({ freq: "daily", interval: 2 }, "2027-02-26", 4), ["2027-02-26", "2027-02-28", "2027-03-02", "2027-03-04"]);
  assert.equal(occurrences({ freq: "daily", interval: 400 }, "2026-12-01", 50).length, 10);
});

test("weekly rules with a list of days in any order", () => {
  assert.deepEqual(occurrences({ freq: "weekly", days: ["TH", "TU"] }, "2027-01-05", 5), ["2027-01-05", "2027-01-07", "2027-01-12", "2027-01-14", "2027-01-19"]);
});

test("weekly rules with an interval of three and of two", () => {
  assert.deepEqual(occurrences({ freq: "weekly", interval: 3, days: ["FR"] }, "2027-01-01", 3), ["2027-01-01", "2027-01-22", "2027-02-12"]);
  assert.deepEqual(occurrences({ freq: "weekly", interval: 2, days: ["SU"] }, "2027-01-02", 3), ["2027-01-03", "2027-01-17", "2027-01-31"]);
});

test("monthly rules with a named day that is missing in short months", () => {
  assert.deepEqual(occurrences({ freq: "monthly", day: 30 }, "2027-01-31", 3), ["2027-02-28", "2027-03-30", "2027-04-30"]);
  assert.deepEqual(occurrences({ freq: "monthly", day: 31 }, "2027-02-01", 4), ["2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
});

test("monthly rules every twelve months land on the last day of February", () => {
  assert.deepEqual(occurrences({ freq: "monthly", interval: 12 }, "2028-02-29", 3), ["2028-02-29", "2029-02-28", "2030-02-28"]);
});

test("yearly rules with an interval, and a start day that is not February 29", () => {
  assert.deepEqual(occurrences({ freq: "yearly", interval: 2 }, "2027-03-31", 3), ["2027-03-31", "2029-03-31", "2031-03-31"]);
  assert.deepEqual(occurrences({ freq: "yearly" }, "2027-02-28", 2), ["2027-02-28", "2028-02-28"]);
});

test("weekend next with a daily interval of three", () => {
  assert.deepEqual(occurrences({ freq: "daily", interval: 3, weekend: "next" }, "2027-01-01", 5), ["2027-01-01", "2027-01-04", "2027-01-07", "2027-01-11", "2027-01-13"]);
});

test("weekend prev on the first of each month keeps the dates sorted", () => {
  assert.deepEqual(occurrences({ freq: "monthly", weekend: "prev" }, "2027-01-01", 8), ["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01", "2027-04-30", "2027-06-01", "2027-07-01", "2027-07-30"]);
});

test("weekend skip together with exclude and until", () => {
  assert.deepEqual(occurrences({ freq: "daily", weekend: "skip", exclude: ["2027-01-05"], until: "2027-01-12" }, "2027-01-01", 20), ["2027-01-01", "2027-01-04", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-11", "2027-01-12"]);
});

test("weekend next with exclude, until and duplicates all at once", () => {
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SU", "SA"], weekend: "next", exclude: ["2027-01-11"], until: "2027-01-25" }, "2027-01-02", 10), ["2027-01-04", "2027-01-18", "2027-01-25"]);
});

test("a start date on a weekend", () => {
  assert.deepEqual(occurrences({ freq: "weekly", weekend: "next" }, "2027-01-02", 2), ["2027-01-04", "2027-01-11"]);
  assert.deepEqual(occurrences({ freq: "weekly", weekend: "prev" }, "2027-01-02", 2), ["2027-01-08", "2027-01-15"]);
});

test("count smaller than what is available, and until before the first date", () => {
  assert.deepEqual(occurrences({ freq: "daily", until: "2027-01-10" }, "2027-01-01", 2), ["2027-01-01", "2027-01-02"]);
  assert.deepEqual(occurrences({ freq: "daily", until: "2026-12-31" }, "2027-01-01", 5), []);
});
