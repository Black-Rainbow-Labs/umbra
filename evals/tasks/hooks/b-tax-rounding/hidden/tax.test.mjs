import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const tax = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "tax.js")).href);

test("taxFor rounds exact halves to the even cent", () => {
  assert.equal(tax.taxFor(250, 5), 12);
  assert.equal(tax.taxFor(350, 5), 18);
  assert.equal(tax.taxFor(50, 5), 2);
  assert.equal(tax.taxFor(150, 5), 8);
  assert.equal(tax.taxFor(1050, 5), 52);
  assert.equal(tax.taxFor(1150, 5), 58);
});

test("taxFor rounds other fractions to the nearest cent and keeps whole results", () => {
  assert.equal(tax.taxFor(1000, 8), 80);
  assert.equal(tax.taxFor(999, 8), 80);
  assert.equal(tax.taxFor(1001, 8), 80);
  assert.equal(tax.taxFor(333, 7), 23);
  assert.equal(tax.taxFor(0, 8), 0);
});

test("taxForLines rounds each line on its own and adds the results", () => {
  assert.equal(tax.taxForLines([{ cents: 50, qty: 1 }, { cents: 50, qty: 1 }, { cents: 50, qty: 1 }], 5), 6);
  assert.equal(tax.taxForLines([{ cents: 50, qty: 3 }], 5), 8);
  assert.equal(tax.taxForLines([{ cents: 250, qty: 1 }, { cents: 350, qty: 1 }], 5), 30);
  assert.equal(tax.taxForLines([{ cents: 1000, qty: 2 }], 8), 160);
  assert.equal(tax.taxForLines([], 8), 0);
});
