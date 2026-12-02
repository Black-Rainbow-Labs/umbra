import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/types.mjs";

const NAMES = ["registerType", "getType", "typeNames", "coerceValue", "formatValue"];

test("the types part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
