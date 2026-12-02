import test from "node:test";
import assert from "node:assert/strict";
import * as t from "../src/tables.mjs";

const cols = [
  { name: "name", type: "text", required: true, unique: true },
  { name: "age", type: "int" },
  { name: "score", type: "float" },
  { name: "active", type: "bool", default: "yes" },
  { name: "born", type: "date" },
  { name: "meta", type: "json" },
];

test.beforeEach(() => {
  t.resetState();
  t.createTable("people", cols);
  t.insertMany("people", [
    { name: "Ann", age: 31, score: 1.5, born: "1993-04-02", meta: '{"k":[1,2]}' },
    { name: "Bob", age: "25", score: "2.5", active: "no", born: "1999-01-30" },
    { name: "Cy", age: 40, score: 3, born: "1984-11-11", meta: { z: 1 } },
    { name: "Di", age: null },
    { name: "Ed", age: 25, score: 0.5, born: "1999-01-30" },
  ]);
});

const names = (where, extra = {}) => t.selectRows("people", { where, columns: ["name"], orderBy: ["name"], ...extra }).map((r) => r.name);

test("types: built in coercion, defaults and failures", () => {
  const ann = t.selectRows("people", { where: "name = 'Ann'" })[0];
  assert.deepEqual([ann.id, ann.age, ann.score, ann.active, ann.born.toISOString(), ann.meta], [1, 31, 1.5, true, "1993-04-02T00:00:00.000Z", { k: [1, 2] }]);
  assert.equal(t.selectRows("people", { where: "name = 'Bob'" })[0].active, false);
  for (const [column, raw] of [["age", "1.5"], ["age", "abc"], ["score", "nan"], ["active", "maybe"], ["born", "2024-13-45"], ["born", "yesterday"], ["meta", "{bad"]]) {
    assert.throws(() => t.insertRow("people", { name: `x${column}${raw}`, [column]: raw }), { code: "BAD_VALUE" }, `${column}=${raw}`);
  }
  assert.throws(() => t.insertRow("people", { name: "Fy", nope: 1 }), { code: "UNKNOWN_COLUMN" });
  assert.deepEqual(t.typeNames(), ["bool", "date", "float", "int", "json", "text"]);
  assert.equal(t.formatValue("bool", true), "yes");
  assert.equal(t.formatValue("date", new Date("2024-02-03T00:00:00Z")), "2024-02-03");
  assert.equal(t.formatValue("int", null), "");
  assert.equal(t.coerceValue("int", ""), null);
});

test("types: a registered type can be used by a new table", () => {
  t.registerType("pct", { parse: (raw) => Number(String(raw).replace("%", "")), check: (v) => v >= 0 && v <= 100, format: (v) => `${v}%` });
  t.createTable("rates", [{ name: "rate", type: "pct" }]);
  t.insertRow("rates", { rate: "12%" });
  assert.equal(t.selectRows("rates")[0].rate, 12);
  assert.throws(() => t.insertRow("rates", { rate: "120%" }), { code: "BAD_VALUE" });
  assert.equal(t.formatValue("pct", 12), "12%");
  assert.ok(t.typeNames().includes("pct"));
  assert.throws(() => t.registerType("bad", { parse: () => 1 }), { code: "BAD_TYPE" });
  assert.throws(() => t.createTable("oops", [{ name: "x", type: "nosuch" }]), { code: "NO_TYPE" });
});

test("tables: schema rules and bookkeeping", () => {
  assert.throws(() => t.createTable("people", cols), { code: "TABLE_EXISTS" });
  assert.throws(() => t.createTable("empty", []), { code: "BAD_SCHEMA" });
  assert.throws(() => t.createTable("dup", [{ name: "a", type: "int" }, { name: "a", type: "int" }]), { code: "BAD_SCHEMA" });
  assert.throws(() => t.getTable("missing"), { code: "NO_TABLE" });
  assert.deepEqual(t.tableNames(), ["people"]);
  assert.equal(t.rowCount("people"), 5);
  t.dropTable("people");
  assert.deepEqual(t.tableNames(), []);
  assert.throws(() => t.dropTable("people"), { code: "NO_TABLE" });
});

test("rows: insertMany is all or nothing and keeps ids and indexes consistent", () => {
  t.createIndex("people", "age");
  assert.throws(() => t.insertMany("people", [{ name: "Gus", age: 70 }, { name: "Hal", age: "old" }]), { code: "BAD_VALUE" });
  assert.equal(t.rowCount("people"), 5);
  assert.deepEqual(names("age = 70"), []);
  assert.equal(t.insertRow("people", { name: "Gus", age: 70 }).id, 6);
  assert.deepEqual(names("age = 70"), ["Gus"]);
  assert.throws(() => t.insertRow("people", { name: "Ann" }), { code: "DUPLICATE" });
});

test("rows: update, delete and the index after them", () => {
  t.createIndex("people", "age");
  assert.equal(t.updateRows("people", "age = 25", { age: 26 }), 2);
  assert.deepEqual(names("age = 26"), ["Bob", "Ed"]);
  assert.deepEqual(names("age = 25"), []);
  assert.throws(() => t.updateRows("people", "", { nope: 1 }), { code: "UNKNOWN_COLUMN" });
  assert.throws(() => t.updateRows("people", "name = 'Ann'", { age: "x" }), { code: "BAD_VALUE" });
  assert.equal(t.deleteRows("people", "age is null"), 1);
  assert.equal(t.deleteRows("people", "age = 26"), 2);
  assert.deepEqual(names(""), ["Ann", "Cy"]);
});

test("where: operators, precedence, null rules and functions", () => {
  assert.deepEqual(names("age > 30 and score < 3 or name = 'Ed'"), ["Ann", "Ed"]);
  assert.deepEqual(names("age > 30 and (score < 3 or name = 'Ed')"), ["Ann"]);
  assert.deepEqual(names("age + 5 * 2 = 41"), ["Ann"]);
  assert.deepEqual(names("-age < -30"), ["Ann", "Cy"]);
  assert.deepEqual(names("age is null"), ["Di"]);
  assert.deepEqual(names("age is not null and age != 25"), ["Ann", "Cy"]);
  assert.deepEqual(names("not age = 25"), ["Ann", "Cy", "Di"]);
  assert.deepEqual(names("born > '1990-01-01'"), []);
  assert.deepEqual(names("year(born) = 1999 and month(born) = 1 and day(born) = 30"), ["Bob", "Ed"]);
  assert.deepEqual(names("upper(name) like 'A%' or lower(name) = 'cy'"), ["Ann", "Cy"]);
  assert.deepEqual(names("len(name) = 2 and contains(name, 'i')"), ["Di"]);
  assert.deepEqual(names("startswith(name, 'B') or endswith(name, 'd')"), ["Bob", "Ed"]);
  assert.deepEqual(names("coalesce(age, 99) = 99"), ["Di"]);
  assert.deepEqual(names("round(score) = 3"), ["Bob", "Cy"]);
  assert.deepEqual(names("active = true and score >= 1"), ["Ann", "Cy"]);
  assert.deepEqual(names("name in ('Ann', 'Zed') or age in (40)"), ["Ann", "Cy"]);
});

test("where: bad text is a BAD_WHERE error", () => {
  for (const bad of ["age >", "(age = 1", "age in 1", "age is 5", "name = 'x", "age $ 1", "nofunc(1) = 1", "age = 1 2"]) {
    assert.throws(() => t.selectRows("people", { where: bad }), { code: "BAD_WHERE" }, bad);
  }
  assert.deepEqual(t.parseWhere("a = 1 and b like 'x'"), { op: "and", left: { op: "==", left: { op: "col", name: "a" }, right: { op: "lit", value: 1 } }, right: { op: "like", left: { op: "col", name: "b" }, right: { op: "lit", value: "x" } } });
  assert.deepEqual(t.tokenizeWhere("a<=1").map((x) => x.value), ["a", "<=", 1]);
  assert.equal(t.evalWhere(t.parseWhere("score * 2"), { score: 4 }), 8);
});

test("where: a custom function sees the row", () => {
  t.registerFunction("Double", function (v) { return v * 2 + (this.row.id === 1 ? 1 : 0); });
  assert.deepEqual(names("double(age) = 63"), ["Ann"]);
  assert.deepEqual(names("double(age) = 50"), ["Bob", "Ed"]);
});

test("where: count_where counts rows of another table", () => {
  t.createTable("cities", [{ name: "city", type: "text" }, { name: "pop", type: "int" }]);
  t.insertMany("cities", [{ city: "Oslo", pop: 700 }, { city: "Rome", pop: 2800 }, { city: "Lima", pop: 9700 }]);
  assert.deepEqual(names("count_where('cities', 'pop > 1000') = 2 and name = 'Ann'"), ["Ann"]);
  assert.equal(t.countWhere("cities", "pop < 1000"), 1);
  assert.equal(t.countWhere("cities"), 3);
});

test("query: ordering, paging, columns and distinct", () => {
  assert.deepEqual(t.selectRows("people", { orderBy: ["age", "name"], columns: ["name", "age"] }).map((r) => `${r.name}:${r.age}`), ["Bob:25", "Ed:25", "Ann:31", "Cy:40", "Di:null"]);
  assert.deepEqual(t.selectRows("people", { orderBy: ["-age", "-name"], columns: ["name"] }).map((r) => r.name), ["Cy", "Ann", "Ed", "Bob", "Di"]);
  assert.deepEqual(t.selectRows("people", { columns: ["age"], distinct: true, orderBy: ["age"] }).map((r) => r.age), [25, 31, 40, null]);
  assert.deepEqual(t.selectRows("people", { orderBy: ["name"], columns: ["name"], limit: 2, offset: 3 }).map((r) => r.name), ["Di", "Ed"]);
  assert.deepEqual(Object.keys(t.selectRows("people", { limit: 1 })[0]), ["id", "name", "age", "score", "active", "born", "meta"]);
  assert.throws(() => t.selectRows("people", { columns: ["nope"] }), { code: "UNKNOWN_COLUMN" });
  const sorted = t.sortRows([{ id: 1, v: 2 }, { id: 2, v: null }, { id: 3, v: 1 }], ["v"]);
  assert.deepEqual(sorted.map((r) => r.id), [3, 1, 2]);
});

test("query: aggregates", () => {
  assert.deepEqual(t.aggregateNames().sort(), ["avg", "count", "distinct", "first", "last", "max", "median", "min", "sum", "variance"]);
  const rows = t.selectRows("people", { orderBy: ["name"] });
  assert.deepEqual(t.aggregateRows(rows, [], { n: ["count", "*"], withAge: ["count", "age"], total: ["sum", "age"], avg: ["avg", "age"], lo: ["min", "age"], hi: ["max", "age"], mid: ["median", "age"], d: ["distinct", "age"], first: ["first", "name"], last: ["last", "name"] }), [{ n: 5, withAge: 4, total: 121, avg: 30.25, lo: 25, hi: 40, mid: 28, d: 3, first: "Ann", last: "Ed" }]);
  assert.deepEqual(t.aggregateRows(rows, ["age"], { n: ["count", "*"] }).map((r) => [r.age, r.n]), [[31, 1], [25, 2], [40, 1], [null, 1]]);
  assert.deepEqual(t.aggregateRows([], [], { n: ["count", "*"], s: ["sum", "x"], a: ["avg", "x"] }), [{ n: 0, s: 0, a: null }]);
  assert.equal(t.aggregateRows([{ v: 2 }, { v: 4 }], [], { var: ["variance", "v"] })[0].var, 1);
  assert.throws(() => t.aggregateRows(rows, [], { x: ["bogus", "age"] }), { code: "BAD_AGGREGATE" });
});

test("query: joins", () => {
  t.createTable("cities", [{ name: "who", type: "text" }, { name: "city", type: "text" }]);
  t.insertMany("cities", [{ who: "Ann", city: "Oslo" }, { who: "Ann", city: "Rome" }, { who: "Zed", city: "Lima" }]);
  const inner = t.joinTables("people", "cities", ["name", "who"]);
  assert.deepEqual(inner.map((r) => [r["people.name"], r["cities.city"]]), [["Ann", "Oslo"], ["Ann", "Rome"]]);
  const left = t.joinTables("people", "cities", ["name", "who"], "left");
  assert.equal(left.length, 6);
  assert.deepEqual(left[2], { "people.id": 2, "people.name": "Bob", "people.age": 25, "people.score": 2.5, "people.active": false, "people.born": new Date("1999-01-30T00:00:00Z"), "people.meta": null, "cities.id": null, "cities.who": null, "cities.city": null });
});

test("output: table, csv, json, markdown and describe", () => {
  const rows = t.selectRows("people", { columns: ["name", "age", "born"], orderBy: ["name"], limit: 3 });
  assert.equal(t.formatTable(rows), ["name | age | born", "-----+-----+-----------", "Ann  | 31  | 1993-04-02", "Bob  | 25  | 1999-01-30", "Cy   | 40  | 1984-11-11"].join("\n"));
  assert.equal(t.formatTable([]), "(no rows)");
  assert.equal(t.toCsv([{ a: "x,y", b: 'say "hi"', c: null }]), 'a,b,c\n"x,y","say ""hi""",\n');
  assert.equal(t.toCsv([]), "");
  assert.equal(t.toJson(rows.slice(0, 2)), '[\n  {"name":"Ann","age":31,"born":"1993-04-02"},\n  {"name":"Bob","age":25,"born":"1999-01-30"}\n]');
  assert.equal(t.toJson([]), "[]");
  assert.equal(t.toMarkdown([{ a: "x|y", b: 2 }]), "| a | b |\n| --- | --- |\n| x\\|y | 2 |");
  t.createIndex("people", "city" in {} ? "city" : "age");
  assert.equal(t.describeTable("people"), ["people (5 rows)", "  name: text (required, unique)", "  age: int (indexed)", "  score: float", "  active: bool", "  born: date", "  meta: json"].join("\n"));
});

test("query: explainWhere names the index or a scan", () => {
  assert.equal(t.explainWhere("people", "age = 25"), "scan");
  t.createIndex("people", "age");
  assert.equal(t.explainWhere("people", "age = 25"), "index on age");
  assert.equal(t.explainWhere("people", "age > 25"), "scan");
  assert.equal(t.explainWhere("people", "age = 25 and name = 'Bob'"), "scan");
  assert.throws(() => t.explainWhere("people", "age ="), { code: "BAD_WHERE" });
  assert.throws(() => t.explainWhere("nope", "age = 1"), { code: "NO_TABLE" });
  assert.deepEqual(t.tableSummary(), [{ name: "people", rows: 5, indexes: ["age"] }]);
});
