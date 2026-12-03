import test from "node:test";
import assert from "node:assert/strict";
import { occurrences } from "../src/recurrence.js";

test("daily rules step by the interval and cross the year end", () => {
  assert.deepEqual(occurrences({ freq: "daily" }, "2026-12-30", 4), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.deepEqual(occurrences({ freq: "daily", interval: 3 }, "2026-12-30", 3), ["2026-12-30", "2027-01-02", "2027-01-05"]);
});

test("weekly rules default to the weekday of the start date", () => {
  assert.deepEqual(occurrences({ freq: "weekly" }, "2026-12-02", 3), ["2026-12-02", "2026-12-09", "2026-12-16"]);
});

test("weekly rules list the days and only produce dates on or after the start", () => {
  assert.deepEqual(occurrences({ freq: "weekly", days: ["MO", "WE", "FR"] }, "2026-12-02", 5), ["2026-12-02", "2026-12-04", "2026-12-07", "2026-12-09", "2026-12-11"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["MO"] }, "2026-12-02", 2), ["2026-12-07", "2026-12-14"]);
});

test("weekly rules with an interval count weeks from the week of the start date", () => {
  assert.deepEqual(occurrences({ freq: "weekly", interval: 2, days: ["MO", "TH"] }, "2026-12-02", 5), ["2026-12-03", "2026-12-14", "2026-12-17", "2026-12-28", "2026-12-31"]);
});

test("weeks start on Monday, so a Sunday belongs to the week before its Monday", () => {
  assert.deepEqual(occurrences({ freq: "weekly", interval: 2, days: ["SU", "MO"] }, "2026-12-06", 5), ["2026-12-06", "2026-12-14", "2026-12-20", "2026-12-28", "2027-01-03"]);
});

test("monthly rules use the last day of a short month and recover afterwards", () => {
  assert.deepEqual(occurrences({ freq: "monthly" }, "2027-01-31", 4), ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  assert.deepEqual(occurrences({ freq: "monthly", interval: 2 }, "2027-12-31", 3), ["2027-12-31", "2028-02-29", "2028-04-30"]);
});

test("monthly rules can name the day, and a first month whose day has passed is skipped", () => {
  assert.deepEqual(occurrences({ freq: "monthly", day: 15 }, "2026-12-20", 3), ["2027-01-15", "2027-02-15", "2027-03-15"]);
  assert.deepEqual(occurrences({ freq: "monthly", day: 15 }, "2026-12-10", 2), ["2026-12-15", "2027-01-15"]);
});

test("yearly rules keep the month and day, and use February 28 when there is no February 29", () => {
  assert.deepEqual(occurrences({ freq: "yearly" }, "2028-02-29", 5), ["2028-02-29", "2029-02-28", "2030-02-28", "2031-02-28", "2032-02-29"]);
  assert.deepEqual(occurrences({ freq: "yearly", interval: 4 }, "2028-02-29", 2), ["2028-02-29", "2032-02-29"]);
});

test("weekend next moves Saturday and Sunday to Monday and removes duplicates", () => {
  assert.deepEqual(occurrences({ freq: "daily", weekend: "next" }, "2026-12-04", 4), ["2026-12-04", "2026-12-07", "2026-12-08", "2026-12-09"]);
});

test("weekend prev moves to Friday, and a date moved before the start is dropped", () => {
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "prev" }, "2026-12-05", 3), ["2026-12-11", "2026-12-18", "2026-12-25"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SU"], weekend: "prev" }, "2026-12-06", 2), ["2026-12-11", "2026-12-18"]);
});

test("weekend skip drops weekend dates", () => {
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA", "SU", "MO"], weekend: "skip" }, "2026-12-05", 3), ["2026-12-07", "2026-12-14", "2026-12-21"]);
});

test("until is inclusive and is applied to the date after the weekend move", () => {
  assert.deepEqual(occurrences({ freq: "daily", until: "2026-12-03" }, "2026-12-01", 10), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "next", until: "2026-12-14" }, "2026-12-05", 5), ["2026-12-07", "2026-12-14"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "next", until: "2026-12-13" }, "2026-12-05", 5), ["2026-12-07"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "prev", until: "2026-12-11" }, "2026-12-05", 5), ["2026-12-11"]);
});

test("exclude is compared with the date after the weekend move, and excluded dates do not count", () => {
  assert.deepEqual(occurrences({ freq: "daily", exclude: ["2026-12-02", "2026-12-04"] }, "2026-12-01", 4), ["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-06"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "next", exclude: ["2026-12-07"] }, "2026-12-05", 2), ["2026-12-14", "2026-12-21"]);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "next", exclude: ["2026-12-05"] }, "2026-12-05", 2), ["2026-12-07", "2026-12-14"]);
});

test("count limits the result, and a count of zero gives nothing", () => {
  assert.deepEqual(occurrences({ freq: "daily" }, "2026-12-01", 0), []);
  assert.equal(occurrences({ freq: "daily" }, "2026-12-01", 7).length, 7);
});

test("nothing later than 3650 days after the start is produced", () => {
  assert.equal(occurrences({ freq: "yearly" }, "2026-06-01", 20).length, 10);
  assert.deepEqual(occurrences({ freq: "weekly", days: ["SA"], weekend: "skip" }, "2026-12-01", 5), []);
});
