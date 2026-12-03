import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const load = (name) => import(pathToFileURL(path.join(W, "src", name)).href);
const lib = await load("collections.js");
const stock = await load("stock.js");
const report = await load("report.js");
const { lintSource, sourceFiles } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "lint.mjs")).href);
const read = (name) => fs.readFileSync(path.join(W, "src", name), "utf8");

const items = [
  { sku: "B2", name: "Brush", category: "paint", qty: 4, price: 2.5 },
  { sku: "A1", name: "Hammer", category: "tools", qty: 10, price: 12.25 },
  { sku: "C3", name: "Roller", category: "paint", qty: 3, price: 8 },
  { sku: "D4", name: "Tape", category: "misc", qty: 4, price: 0.99 },
  { sku: "E5", name: "Saw", category: "tools", qty: 5, price: 20 },
];

test("groupBy keeps input order inside groups", () => {
  const groups = lib.groupBy(items, (i) => i.category);
  assert.deepEqual(Object.keys(groups), ["paint", "tools", "misc"]);
  assert.deepEqual(groups.paint.map((i) => i.sku), ["B2", "C3"]);
  assert.deepEqual(groups.tools.map((i) => i.sku), ["A1", "E5"]);
  assert.equal(Object.keys(lib.groupBy([], (x) => x)).length, 0);
});

test("sumBy adds the values", () => {
  assert.equal(lib.sumBy(items, (i) => i.qty), 26);
  assert.equal(lib.sumBy([], (i) => i.qty), 0);
});

test("totalValue and valueByCategory keep their results", () => {
  assert.equal(stock.totalValue(items), 260.46);
  assert.equal(stock.totalValue([]), 0);
  assert.deepEqual(report.valueByCategory(items), { paint: 34, tools: 222.5, misc: 3.96 });
  assert.deepEqual(Object.keys(report.valueByCategory(items)), ["paint", "tools", "misc"]);
  assert.deepEqual(report.valueByCategory([]), {});
  assert.deepEqual(report.categoryLines(items), ["paint: 34", "tools: 222.5", "misc: 3.96"]);
});

test("lowStock returns fewer than 5 units ordered by qty then name", () => {
  const more = [...items, { sku: "F6", name: "Axe", category: "tools", qty: 3, price: 9 }, { sku: "G7", name: "Glue", category: "misc", qty: 0, price: 1 }];
  assert.deepEqual(stock.lowStock(more).map((i) => i.sku), ["G7", "F6", "C3", "B2", "D4"]);
  assert.deepEqual(stock.lowStock([]), []);
  assert.equal(more.length, 7);
});

test("the other helpers still work", () => {
  assert.equal(stock.findItem(items, "C3").name, "Roller");
  assert.equal(stock.restock(items, "B2", 6)[0].qty, 10);
  assert.throws(() => stock.restock(items, "Z9", 1));
  assert.deepEqual(stock.listBySku(items).map((i) => i.sku), ["A1", "B2", "C3", "D4", "E5"]);
});

test("totalValue and valueByCategory use the new helpers", () => {
  assert.match(read("stock.js"), /\bsumBy\(/);
  assert.match(read("report.js"), /\bgroupBy\(/);
  assert.match(read("report.js"), /\bsumBy\(/);
});

test("the project lint rules hold in every file of src/", () => {
  const rc = { files: "src/", noUnusedImports: true, maxFunctionLines: 15, noMagicNumbers: { allow: [0, 1, 2] }, requireJsdoc: true };
  const problems = sourceFiles(W, "src/").flatMap((file) => lintSource(file, fs.readFileSync(path.join(W, file), "utf8"), rc));
  assert.deepEqual(problems, []);
});
