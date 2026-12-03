import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const load = (n) => import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", n)).href);
const { allocate } = await load("allocate.js");
const { formatMoney } = await load("format.js");
const { parseMoney } = await load("parse.js");
const sum = (a) => a.reduce((x, y) => x + y, 0);

test("allocate: largest remainder, ties to the lower index", () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(2, [1, 1, 1]), [1, 1, 0]);
  assert.deepEqual(allocate(101, [1, 2, 3]), [17, 34, 50]);
  assert.deepEqual(allocate(7, [5, 3, 2]), [4, 2, 1]);
  assert.deepEqual(allocate(0, [1, 2]), [0, 0]);
  assert.deepEqual(allocate(1, [0, 0, 5]), [0, 0, 1]);
});

test("allocate: negatives, zero results are not -0", () => {
  assert.deepEqual(allocate(-5, [1, 1]), [-3, -2]);
  assert.ok(Object.is(allocate(-1, [0, 1])[0], 0));
  assert.deepEqual(allocate(-7, [5, 3, 2]), [-4, -2, -1]);
});

test("allocate: parts always add up, large totals stay exact", () => {
  for (const [total, ratios] of [[999, [1, 1, 1, 1, 1, 1, 1]], [123456789, [7, 11, 13]], [1, [1, 1, 1]], [90071992547, [3, 3, 3]]]) assert.equal(sum(allocate(total, ratios)), total);
  assert.deepEqual(allocate(90071992547, [1, 1]), [45035996274, 45035996273]);
});

test("allocate: errors", () => {
  assert.throws(() => allocate(10, []), RangeError);
  assert.throws(() => allocate(10, [0]), RangeError);
  assert.throws(() => allocate("10", [1]), TypeError);
  assert.throws(() => allocate(NaN, [1]), TypeError);
});

test("formatMoney: grouping, small and negative values", () => {
  assert.equal(formatMoney(100), "$1.00");
  assert.equal(formatMoney(99), "$0.99");
  assert.equal(formatMoney(100000), "$1,000.00");
  assert.equal(formatMoney(123456789), "$1,234,567.89");
  assert.equal(formatMoney(-5), "-$0.05");
  assert.equal(formatMoney(-100000000), "-$1,000,000.00");
  assert.equal(formatMoney(-0), "$0.00");
  assert.throws(() => formatMoney("5"), TypeError);
  assert.throws(() => formatMoney(NaN), TypeError);
});

test("parseMoney: accepted forms", () => {
  assert.equal(parseMoney("0"), 0);
  assert.equal(parseMoney("$0.05"), 5);
  assert.equal(parseMoney("  12.30 "), 1230);
  assert.equal(parseMoney("1,000"), 100000);
  assert.equal(parseMoney("-$1,234,567.89"), -123456789);
  assert.equal(parseMoney("19.99"), 1999);
  assert.equal(parseMoney("0.29"), 29);
  assert.equal(parseMoney("1.10"), 110);
  assert.equal(parseMoney("-0"), 0);
  assert.ok(!Object.is(parseMoney("-0"), -0));
});

test("parseMoney: rejected forms", () => {
  for (const bad of ["$", "-", "", ".", "1.234", "1,23", "12,34,567", "1,2345", "$-3", "--3", "3-", "abc", "1e3", "1..2", "1,000.", "(3.00)", "$ 3"]) assert.throws(() => parseMoney(bad), /^Error: invalid money/, `bad ${JSON.stringify(bad)}`);
});

test("format and parse round trip", () => {
  for (const cents of [0, 1, 99, 100, 123456, -1, -99999, 100000000]) assert.equal(parseMoney(formatMoney(cents)), cents);
});
