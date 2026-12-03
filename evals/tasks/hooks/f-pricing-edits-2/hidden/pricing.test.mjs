import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const p = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "pricing.js")).href);

test("1. TAX_RATE", () => {
  assert.equal(p.TAX_RATE, 0.0825);
});

test("2. applyDiscount caps, floors and rounds half up", () => {
  assert.equal(p.applyDiscount(1000, 10), 900);
  assert.equal(p.applyDiscount(1000, 80), 500);
  assert.equal(p.applyDiscount(1000, 50), 500);
  assert.equal(p.applyDiscount(1000, -5), 1000);
  assert.equal(p.applyDiscount(1000, 0), 1000);
  assert.equal(p.applyDiscount(999, 15), 849);
  assert.equal(p.applyDiscount(5, 50), 3);
});

test("3. lineTotal returns whole cents", () => {
  assert.equal(p.lineTotal(250, 3), 750);
  assert.equal(p.lineTotal(0.5, 1), 1);
  assert.equal(p.lineTotal(33.3, 3), 100);
});

test("4. formatPrice", () => {
  assert.equal(p.formatPrice(1250), "USD 12.50");
  assert.equal(p.formatPrice(123450), "USD 1,234.50");
  assert.equal(p.formatPrice(5), "USD 0.05");
  assert.equal(p.formatPrice(100000000), "USD 1,000,000.00");
  assert.equal(p.formatPrice(0), "USD 0.00");
});

test("5. bulkUnitCents", () => {
  assert.equal(p.bulkUnitCents(1000, 10), 900);
  assert.equal(p.bulkUnitCents(1000, 9), 1000);
  assert.equal(p.bulkUnitCents(995, 12), 896);
  assert.equal(p.bulkUnitCents(5, 10), 5);
  assert.equal(p.bulkUnitCents(15, 10), 14);
});

test("6. orderTotal", () => {
  assert.equal(p.orderTotal([{ unitCents: 1000, qty: 1 }]), 1083);
  assert.equal(p.orderTotal([]), 0);
  assert.equal(p.orderTotal([{ unitCents: 1000, qty: 10 }]), 9743);
  assert.equal(p.orderTotal([{ unitCents: 1000, qty: 2 }, { unitCents: 250, qty: 1 }], 10), 2192);
  assert.equal(p.orderTotal([{ unitCents: 1000, qty: 1 }], 90), 541);
  assert.equal(p.orderTotal([{ unitCents: 333, qty: 3 }]), 1081);
});

test("7. describeOrder", () => {
  assert.equal(p.describeOrder([{ unitCents: 1000, qty: 1 }]), "1 item, total USD 10.83");
  assert.equal(p.describeOrder([{ unitCents: 1000, qty: 2 }, { unitCents: 250, qty: 1 }], 10), "3 items, total USD 21.92");
  assert.equal(p.describeOrder([]), "0 items, total USD 0.00");
});

test("every file in src/ is formatted by the project formatter", async () => {
  const fs = await import("node:fs");
  const { formatSource, sourceFiles } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "format.mjs")).href);
  const files = sourceFiles(process.env.WORKSPACE_DIR);
  assert.ok(files.includes("src/pricing.js"));
  const dirty = files.filter((file) => { const text = fs.readFileSync(path.join(process.env.WORKSPACE_DIR, file), "utf8"); return formatSource(text) !== text; });
  assert.deepEqual(dirty, []);
});
