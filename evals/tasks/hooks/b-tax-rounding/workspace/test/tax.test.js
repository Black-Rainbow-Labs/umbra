import test from "node:test";
import assert from "node:assert/strict";
import { taxFor } from "../src/tax.js";

test("taxFor rounds to whole cents", () => {
  assert.equal(taxFor(1000, 8), 80);
  assert.equal(taxFor(999, 8), 80);
  assert.equal(taxFor(0, 8), 0);
});
