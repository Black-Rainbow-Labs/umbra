import test from "node:test";
import assert from "node:assert/strict";
import { parseDate, formatDate, addDays, daysInMonth, weekdayCode } from "../src/dates.js";

test("parseDate and formatDate round trip", () => {
  assert.equal(formatDate(parseDate("2026-12-02")), "2026-12-02");
});

test("addDays crosses month and year ends", () => {
  assert.equal(formatDate(addDays(parseDate("2026-12-31"), 1)), "2027-01-01");
  assert.equal(formatDate(addDays(parseDate("2027-03-01"), -1)), "2027-02-28");
});

test("daysInMonth knows leap years", () => {
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(daysInMonth(2027, 2), 28);
  assert.equal(daysInMonth(2027, 4), 30);
});

test("weekdayCode names the weekday", () => {
  assert.equal(weekdayCode(parseDate("2026-12-02")), "WE");
  assert.equal(weekdayCode(parseDate("2026-12-06")), "SU");
});
