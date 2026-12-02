import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/cursor.mjs";

const NAMES = ["peekToken", "acceptToken"];

test("the cursor part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
