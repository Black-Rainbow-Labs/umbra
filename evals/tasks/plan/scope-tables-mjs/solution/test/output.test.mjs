import test from "node:test";
import assert from "node:assert/strict";
import * as part from "../src/tables/output.mjs";

const NAMES = ["tableSummary", "formatTable", "toCsv", "toJson", "toMarkdown", "describeTable"];

test("the output part exports its names", () => {
  const missing = NAMES.filter((name) => !(name in part));
  assert.deepEqual(missing, []);
});
