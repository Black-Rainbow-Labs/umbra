import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/matching.mjs";

const NAMES = ["addToIndex", "indexKey", "rebuildIndexes", "explainWhere", "matchingRows"];

test("the matching part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
