import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/state.mjs";

const NAMES = ["state", "TableError", "resetState", "getStats", "getQueryLog", "recordQuery"];

test("the state part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
