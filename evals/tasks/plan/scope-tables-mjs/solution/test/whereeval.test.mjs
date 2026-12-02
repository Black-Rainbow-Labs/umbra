import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/whereeval.mjs";

const NAMES = ["FUNCTIONS", "registerFunction", "evalWhere"];

test("the whereeval part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
