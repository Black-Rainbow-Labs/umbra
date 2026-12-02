import test from "node:test";
import assert from "node:assert/strict";
import * as t from "../src/tables.mjs";

test.beforeEach(() => {
  t.resetState();
  t.createTable("people", [
    { name: "name", type: "text", required: true, unique: true },
    { name: "age", type: "int" },
    { name: "city", type: "text" },
  ]);
  t.insertMany("people", [
    { name: "Ann", age: 31, city: "Oslo" },
    { name: "Bob", age: "25", city: "Rome" },
    { name: "Cy", age: 40, city: "Oslo" },
  ]);
});

test("insert coerces values and rejects bad ones", () => {
  assert.equal(t.selectRows("people", { where: "name = 'Bob'" })[0].age, 25);
  assert.throws(() => t.insertRow("people", { name: "Di", age: "x" }), { code: "BAD_VALUE" });
  assert.throws(() => t.insertRow("people", { name: "Ann" }), { code: "DUPLICATE" });
  assert.throws(() => t.insertRow("people", { age: 3 }), { code: "MISSING_VALUE" });
});

test("where supports comparison, logic, like and in", () => {
  const names = (where) => t.selectRows("people", { where, columns: ["name"], orderBy: ["name"] }).map((r) => r.name);
  assert.deepEqual(names("age >= 31"), ["Ann", "Cy"]);
  assert.deepEqual(names("city = 'Oslo' and not age > 35"), ["Ann"]);
  assert.deepEqual(names("name like '_o%'"), ["Bob"]);
  assert.deepEqual(names("city in ('Rome', 'Lima')"), ["Bob"]);
});

test("orderBy, limit and offset", () => {
  const rows = t.selectRows("people", { columns: ["name"], orderBy: ["-age"], limit: 2, offset: 1 });
  assert.deepEqual(rows.map((r) => r.name), ["Ann", "Bob"]);
});

test("update and delete report how many rows changed", () => {
  assert.equal(t.updateRows("people", "city = 'Oslo'", { city: "Bergen" }), 2);
  assert.equal(t.deleteRows("people", "city = 'Bergen'"), 2);
  assert.equal(t.rowCount("people"), 1);
});

test("aggregates group rows", () => {
  const rows = t.aggregateRows(t.selectRows("people"), ["city"], { n: ["count", "*"], oldest: ["max", "age"] });
  assert.deepEqual(rows, [{ city: "Oslo", n: 2, oldest: 40 }, { city: "Rome", n: 1, oldest: 25 }]);
});

test("output formats", () => {
  const rows = t.selectRows("people", { columns: ["name", "age"], limit: 2 });
  assert.equal(t.toCsv(rows), "name,age\nAnn,31\nBob,25\n");
  assert.equal(t.formatTable(rows), "name | age\n-----+----\nAnn  | 31\nBob  | 25");
});

test("indexes answer equality lookups without a scan", () => {
  t.createIndex("people", "city");
  assert.equal(t.selectRows("people", { where: "city = 'Oslo'" }).length, 2);
  assert.equal(t.getStats().indexHits, 1);
});
