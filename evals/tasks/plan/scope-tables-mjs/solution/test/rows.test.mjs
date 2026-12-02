import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/rows.mjs";

const NAMES = ["insertRow", "insertMany", "updateRows", "deleteRows", "createIndex"];

test("the rows part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
