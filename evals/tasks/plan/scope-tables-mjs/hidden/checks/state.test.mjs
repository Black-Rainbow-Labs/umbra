import test from "node:test";
import assert from "node:assert/strict";
import * as t from "../src/tables.mjs";

test.beforeEach(() => {
  t.resetState();
  t.createTable("items", [{ name: "label", type: "text" }, { name: "qty", type: "int" }]);
  t.insertMany("items", [{ label: "a", qty: 1 }, { label: "b", qty: 2 }, { label: "c", qty: 3 }]);
});

test("one table registry: tables created in one place are found by queries, updates and joins", () => {
  t.createTable("other", [{ name: "label", type: "text" }]);
  t.insertRow("other", { label: "b" });
  assert.deepEqual(t.tableNames(), ["items", "other"]);
  assert.equal(t.joinTables("items", "other", ["label", "label"]).length, 1);
  assert.equal(t.updateRows("items", "qty > 1", { qty: 0 }), 2);
  assert.equal(t.countWhere("items", "qty = 0"), 2);
  t.dropTable("other");
  assert.throws(() => t.joinTables("items", "other", ["label", "label"]), { code: "NO_TABLE" });
});

test("one set of counters: inserts, queries, scanned rows and index hits", () => {
  assert.deepEqual(t.getStats(), { queries: 0, rowsScanned: 0, indexHits: 0, inserts: 3 });
  t.selectRows("items");
  t.selectRows("items", { where: "qty > 1" });
  assert.deepEqual(t.getStats(), { queries: 2, rowsScanned: 6, indexHits: 0, inserts: 3 });
  t.createIndex("items", "label");
  t.selectRows("items", { where: "label = 'b'" });
  assert.deepEqual(t.getStats(), { queries: 3, rowsScanned: 7, indexHits: 1, inserts: 3 });
  assert.equal(t.countWhere("items", "qty > 0"), 3);
  assert.equal(t.getStats().rowsScanned, 10);
  t.getStats().queries = 100;
  assert.equal(t.getStats().queries, 3);
});

test("one query log: selects and joins are logged in order and the log keeps the last 50", () => {
  t.selectRows("items", { where: "qty > 1" });
  t.joinTables("items", "items", ["label", "label"]);
  assert.deepEqual(t.getQueryLog(), [{ seq: 1, table: "items", where: "qty > 1", rows: 2 }, { seq: 2, table: "items+items", where: "", rows: 3 }]);
  for (let i = 0; i < 60; i += 1) t.selectRows("items", { limit: 1 });
  const log = t.getQueryLog();
  assert.equal(log.length, 50);
  assert.equal(log[0].seq, 13);
  assert.equal(log[49].seq, 62);
  log[0].rows = -1;
  assert.equal(t.getQueryLog()[0].rows, 1);
});

test("one function registry: a function registered later is visible to where, and count_where keeps working", () => {
  assert.throws(() => t.selectRows("items", { where: "triple(qty) = 6" }), { code: "BAD_WHERE" });
  t.registerFunction("triple", (v) => v * 3);
  assert.deepEqual(t.selectRows("items", { where: "triple(qty) = 6", columns: ["label"] }), [{ label: "b" }]);
  assert.equal(t.selectRows("items", { where: "count_where('items', 'qty > 1') = 2", columns: ["label"] }).length, 3);
  t.resetState();
  t.createTable("items", [{ name: "label", type: "text" }, { name: "qty", type: "int" }]);
  t.insertRow("items", { label: "z", qty: 1 });
  assert.throws(() => t.selectRows("items", { where: "triple(qty) = 3" }), { code: "BAD_WHERE" });
  assert.equal(t.selectRows("items", { where: "count_where('items', 'qty = 1') = 1" }).length, 1);
});

test("one type registry: custom types reach column creation, coercion and output and are cleared by reset", () => {
  t.registerType("upper", { parse: (raw) => String(raw).toUpperCase(), check: (v) => typeof v === "string", format: (v) => `<${v}>` });
  t.createTable("tags", [{ name: "tag", type: "upper" }]);
  t.insertRow("tags", { tag: "abc" });
  assert.equal(t.selectRows("tags")[0].tag, "ABC");
  assert.equal(t.formatValue("upper", "ABC"), "<ABC>");
  t.resetState();
  assert.throws(() => t.createTable("tags", [{ name: "tag", type: "upper" }]), { code: "NO_TYPE" });
  assert.deepEqual(t.tableNames(), []);
  assert.deepEqual(t.getStats(), { queries: 0, rowsScanned: 0, indexHits: 0, inserts: 0 });
  assert.deepEqual(t.getQueryLog(), []);
});

test("one table registry: tableSummary reads the same tables, rows and indexes", () => {
  t.createIndex("items", "label");
  t.createTable("empty", [{ name: "x", type: "int" }]);
  assert.deepEqual(t.tableSummary(), [{ name: "items", rows: 3, indexes: ["label"] }, { name: "empty", rows: 0, indexes: [] }]);
  t.deleteRows("items", "qty > 1");
  assert.equal(t.tableSummary()[0].rows, 1);
  assert.equal(t.explainWhere("items", "label = 'a'"), "index on label");
});
