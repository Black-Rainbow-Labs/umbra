import test from "node:test";
import assert from "node:assert/strict";
import { summarizeByRegion } from "../src/report.js";

test("summarizeByRegion counts and totals per region", () => {
  const rows = summarizeByRegion([{ region: "west", amount: 5 }, { region: "east", amount: 7 }, { region: "west", amount: 1 }]);
  assert.deepEqual(rows, [{ region: "east", count: 1, total: 7 }, { region: "west", count: 2, total: 6 }]);
});
