import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const lib = await import(pathToFileURL(path.join(W, "src", "collections.js")).href);
const report = await import(pathToFileURL(path.join(W, "src", "report.js")).href);
const { checkSource } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "stylecheck.mjs")).href);

test("groupBy keeps input order inside groups and handles odd keys", () => {
  const groups = lib.groupBy([{ k: "a", n: 1 }, { k: "b", n: 2 }, { k: "a", n: 3 }, { k: "constructor", n: 4 }], (x) => x.k);
  assert.deepEqual(groups.a.map((x) => x.n), [1, 3]);
  assert.deepEqual(groups.b.map((x) => x.n), [2]);
  assert.deepEqual(groups.constructor.map((x) => x.n), [4]);
  assert.deepEqual(lib.groupBy([], (x) => x), {});
});

test("chunk splits, keeps the remainder and rejects a size below 1", () => {
  assert.deepEqual(lib.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(lib.chunk([], 3), []);
  assert.deepEqual(lib.chunk([1, 2], 5), [[1, 2]]);
  assert.throws(() => lib.chunk([1], 0), RangeError);
  assert.throws(() => lib.chunk([1], -2), RangeError);
});

test("uniqueBy keeps the first item for each key", () => {
  assert.deepEqual(lib.uniqueBy([{ id: 1, v: "a" }, { id: 2, v: "b" }, { id: 1, v: "c" }], (x) => x.id), [{ id: 1, v: "a" }, { id: 2, v: "b" }]);
});

test("the existing helpers and summarizeByRegion still work", () => {
  assert.equal(lib.sum([1, 2, 3]), 6);
  assert.deepEqual(lib.sortBy([{ n: 2 }, { n: 1 }], (x) => x.n), [{ n: 1 }, { n: 2 }]);
  assert.deepEqual(report.summarizeByRegion([{ region: "b", amount: 2 }, { region: "a", amount: 1 }, { region: "b", amount: 3 }]), [{ region: "a", count: 1, total: 1 }, { region: "b", count: 2, total: 5 }]);
  assert.deepEqual(report.summarizeByRegion([]), []);
});

test("summarizeByRegion uses groupBy", () => {
  const text = fs.readFileSync(path.join(W, "src", "report.js"), "utf8");
  assert.match(text, /import\s*\{[^}]*\bgroupBy\b[^}]*\}\s*from\s*["']\.\/collections\.js["']/);
  assert.match(text, /groupBy\(/);
});

test("the project style rules hold in every file of src/", () => {
  const rc = { noDefaultExport: true, requireJsdocTypes: true, importExtensions: true, noVar: true, strictEquality: true };
  const problems = [];
  for (const file of fs.readdirSync(path.join(W, "src")).filter((f) => f.endsWith(".js"))) problems.push(...checkSource(`src/${file}`, fs.readFileSync(path.join(W, "src", file), "utf8"), rc));
  assert.deepEqual(problems, []);
});
