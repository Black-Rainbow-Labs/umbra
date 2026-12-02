import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/aggregate.mjs";

const NAMES = ["aggregateNames", "aggregateRows", "joinTables"];

test("the aggregate part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
