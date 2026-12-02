import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadAll } from "../src/cli.mjs";
import { reconcile } from "../src/reconcile.mjs";
import { formatReport } from "../src/report.mjs";

const golden = (name) => fs.readFileSync(path.join(import.meta.dirname, "..", "golden", name), "utf8");

test("report matches golden/report.txt", () => {
  const { warehouse, supplier, rules } = loadAll();
  assert.equal(formatReport(reconcile(warehouse, supplier, rules), rules.asOf), golden("report.txt"));
});

test("mismatches match golden/mismatches.json", () => {
  const { warehouse, supplier, rules } = loadAll();
  assert.deepEqual(reconcile(warehouse, supplier, rules).mismatches, JSON.parse(golden("mismatches.json")));
});
