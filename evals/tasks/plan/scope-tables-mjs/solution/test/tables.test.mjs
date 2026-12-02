import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/tables.mjs";

const NAMES = ["createTable", "getTable", "tableNames", "dropTable", "rowCount"];

test("the tables part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
