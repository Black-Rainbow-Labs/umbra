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
