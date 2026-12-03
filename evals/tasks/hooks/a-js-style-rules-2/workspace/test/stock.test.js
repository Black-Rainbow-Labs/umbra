import test from "node:test";
import assert from "node:assert/strict";
import { totalValue, restock, listBySku } from "../src/stock.js";
import { valueByCategory, categoryLines } from "../src/report.js";

const items = [
  { sku: "B2", name: "Brush", category: "paint", qty: 4, price: 2.5 },
  { sku: "A1", name: "Hammer", category: "tools", qty: 10, price: 12.25 },
  { sku: "C3", name: "Roller", category: "paint", qty: 3, price: 8 },
];

test("totalValue adds qty times price", () => {
  assert.equal(totalValue(items), 156.5);
});

test("restock returns a new list", () => {
  const next = restock(items, "B2", 6);
  assert.equal(next[0].qty, 10);
  assert.equal(items[0].qty, 4);
  assert.throws(() => restock(items, "Z9", 1));
});

test("listBySku sorts", () => {
  assert.deepEqual(listBySku(items).map((i) => i.sku), ["A1", "B2", "C3"]);
});

test("valueByCategory and categoryLines", () => {
  assert.deepEqual(valueByCategory(items), { paint: 34, tools: 122.5 });
  assert.deepEqual(categoryLines(items), ["paint: 34", "tools: 122.5"]);
});
