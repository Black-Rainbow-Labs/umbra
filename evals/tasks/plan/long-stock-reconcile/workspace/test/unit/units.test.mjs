import test from "node:test";
import assert from "node:assert/strict";
import { summaryLine } from "../../src/summary.mjs";
import { parseCsv } from "../../src/parse.mjs";
import { reconcile } from "../../src/reconcile.mjs";

test("summaryLine says mismatch for one and mismatches otherwise", () => {
  assert.equal(summaryLine(0), "0 mismatches");
  assert.equal(summaryLine(1), "1 mismatch");
  assert.equal(summaryLine(2), "2 mismatches");
});

test("parseCsv reads plain lines", () => {
  assert.deepEqual(parseCsv("a,b\n1,2\n"), [{ a: "1", b: "2" }]);
});

test("reconcile matches equal counts", () => {
  const r = reconcile([{ sku: "A", category: "unit", qty: 3 }], [{ sku: "A", description: "x", qty: 3 }], { tolerance: {}, ignorePrefixes: [] });
  assert.equal(r.matched, 1);
});
