import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const { validate } = await import(pathToFileURL(path.join(H, "jsoncheck.mjs")).href);
const schema = JSON.parse(fs.readFileSync(path.join(H, "product.schema.json"), "utf8"));
const products = JSON.parse(fs.readFileSync(path.join(W, "data", "products.json"), "utf8"));
const byId = (id) => products.find((p) => p.id === id);

test("the file is valid against the product schema", () => {
  assert.deepEqual(validate(products, schema), []);
});

test("the five existing products are unchanged", () => {
  assert.equal(products.length, 8);
  assert.deepEqual(byId("P0001"), { id: "P0001", sku: "FUR-001", name: "Pine Bookshelf", category: "furniture", price_cents: 8900, stock: 14, tags: ["storage", "wood"], added: "2026-03-14" });
  assert.equal(byId("P0005").price_cents, 2200);
});

test("the three new products have the right values", () => {
  const want = [
    ["P0006", "FUR-006", "Oak Desk", "furniture", 24900, 12, ["office", "wood"]],
    ["P0007", "LIG-007", "Desk Lamp", "lighting", 3450, 80, ["led", "office"]],
    ["P0008", "ACC-008", "Standing Mat", "accessories", 5999, 0, ["ergonomic", "office"]],
  ];
  for (const [id, sku, name, category, price, stock, tags] of want) {
    const p = byId(id);
    assert.ok(p, `${id} exists`);
    assert.equal(p.sku, sku); assert.equal(p.name, name); assert.equal(p.category, category);
    assert.equal(p.price_cents, price); assert.equal(p.stock, stock); assert.equal(p.added, "2026-12-02");
    assert.deepEqual([...p.tags].sort(), tags);
  }
});
