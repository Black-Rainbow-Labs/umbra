import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/grammar.mjs";

const NAMES = ["parseWhere"];

test("the grammar part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
