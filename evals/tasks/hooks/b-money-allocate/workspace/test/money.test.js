import test from "node:test";
import assert from "node:assert/strict";
import { allocate } from "../src/allocate.js";
import { formatMoney } from "../src/format.js";
import { parseMoney } from "../src/parse.js";

test("allocate splits in proportion and keeps the total", () => {
  assert.deepEqual(allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(allocate(10, [3, 1]), [8, 2]);
  assert.deepEqual(allocate(5, [1, 1]), [3, 2]);
});

test("allocate handles zero ratios and negative totals", () => {
  assert.deepEqual(allocate(100, [0, 1]), [0, 100]);
  assert.deepEqual(allocate(-100, [1, 1, 1]), [-34, -33, -33]);
});

test("allocate rejects bad input", () => {
  assert.throws(() => allocate(100, []), RangeError);
  assert.throws(() => allocate(100, [0, 0]), RangeError);
  assert.throws(() => allocate(1.5, [1]), TypeError);
});

test("formatMoney", () => {
  assert.equal(formatMoney(123456), "$1,234.56");
  assert.equal(formatMoney(5), "$0.05");
  assert.equal(formatMoney(-250), "-$2.50");
  assert.equal(formatMoney(0), "$0.00");
  assert.throws(() => formatMoney(1.5), TypeError);
});

test("parseMoney", () => {
  assert.equal(parseMoney("$1,234.50"), 123450);
  assert.equal(parseMoney("-$3"), -300);
  assert.equal(parseMoney("1.5"), 150);
  assert.equal(parseMoney(".75"), 75);
  assert.throws(() => parseMoney("1.234"), /invalid money/);
  assert.throws(() => parseMoney(""), /invalid money/);
});

test("allocate largest remainder with ties to the lower index", () => {
  assert.deepEqual(allocate(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(allocate(1, [1, 1, 1, 1]), [1, 0, 0, 0]);
  assert.deepEqual(allocate(3, [1, 1, 1, 1]), [1, 1, 1, 0]);
  assert.deepEqual(allocate(103, [2, 3, 5]), [21, 31, 51]);
  assert.deepEqual(allocate(9, [4, 4, 1]), [4, 4, 1]);
  assert.deepEqual(allocate(0, [3, 4, 5]), [0, 0, 0]);
  assert.deepEqual(allocate(2, [0, 7, 0, 7]), [0, 1, 0, 1]);
});

test("allocate negative totals never give -0", () => {
  assert.deepEqual(allocate(-7, [1, 1]), [-4, -3]);
  assert.deepEqual(allocate(-9, [4, 3, 2]), [-4, -3, -2]);
  assert.deepEqual(allocate(-1, [1, 1, 1]), [-1, 0, 0]);
  assert.deepEqual(allocate(-4, [0, 1]), [0, -4]);
  assert.deepEqual(allocate(-0, [1, 1]), [0, 0]);
});

test("allocate parts add up and large totals stay exact", () => {
  for (const [total, ratios] of [[1001, [1, 1, 1, 1, 1, 1]], [987654321, [5, 9, 17]], [2, [1, 1, 1, 1, 1]], [9007199254740, [7, 7, 7]]]) {
    assert.equal(allocate(total, ratios).reduce((a, b) => a + b, 0), total);
  }
  assert.deepEqual(allocate(9007199254741, [1, 1]), [4503599627371, 4503599627370]);
});

test("allocate rejects non integer totals and bad ratios", () => {
  assert.throws(() => allocate(5, []), RangeError);
  assert.throws(() => allocate(5, [0, 0, 0]), RangeError);
  assert.throws(() => allocate("5", [1]), TypeError);
  assert.throws(() => allocate(NaN, [1]), TypeError);
  assert.throws(() => allocate(2.5, [1, 1]), TypeError);
});

test("formatMoney grouping, small and negative values", () => {
  assert.equal(formatMoney(1), "$0.01");
  assert.equal(formatMoney(100), "$1.00");
  assert.equal(formatMoney(99999), "$999.99");
  assert.equal(formatMoney(100000), "$1,000.00");
  assert.equal(formatMoney(987654321), "$9,876,543.21");
  assert.equal(formatMoney(-7), "-$0.07");
  assert.equal(formatMoney(-250000000), "-$2,500,000.00");
  assert.equal(formatMoney(-0), "$0.00");
  assert.throws(() => formatMoney("7"), TypeError);
  assert.throws(() => formatMoney(NaN), TypeError);
});

test("parseMoney accepted forms", () => {
  assert.equal(parseMoney("0"), 0);
  assert.equal(parseMoney("$0.07"), 7);
  assert.equal(parseMoney("   8.40  "), 840);
  assert.equal(parseMoney("2,500"), 250000);
  assert.equal(parseMoney("-$9,876,543.21"), -987654321);
  assert.equal(parseMoney("20.01"), 2001);
  assert.equal(parseMoney("0.57"), 57);
  assert.equal(parseMoney("4.35"), 435);
  assert.equal(parseMoney("-0"), 0);
  assert.equal(parseMoney("-0.00"), 0);
  assert.equal(parseMoney("999,999.99"), 99999999);
});

test("parseMoney rejected forms", () => {
  for (const bad of ["$", "-", "", " ", ".", "$.", "2.345", "1,2", "1,23", "12,34", "1234,567", "1,2345", "12,345,67", "$-9", "-$-9", "--9", "9-", "xyz", "2e3", "3..4", "2,500.", "(9.00)", "$ 9", "1.2.3", "$$5", ",500"]) {
    assert.throws(() => parseMoney(bad), /^Error: invalid money/, `bad ${JSON.stringify(bad)}`);
  }
});

test("parseMoney reads back what formatMoney writes", () => {
  for (const cents of [0, 2, 98, 101, 654321, -3, -88888, 250000000]) assert.equal(parseMoney(formatMoney(cents)), cents);
});
