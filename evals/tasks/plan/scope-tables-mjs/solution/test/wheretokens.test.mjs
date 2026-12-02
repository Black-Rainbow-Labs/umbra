import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/wheretokens.mjs";

const NAMES = ["tokenizeWhere"];

test("the wheretokens part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
