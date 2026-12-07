import test from "node:test";
import assert from "node:assert/strict";
import { toCents } from "../src/money.mjs";

test("toCents rounds to whole cents", () => {
  assert.equal(toCents(19.99), 1999);
  assert.equal(toCents(0.1 + 0.2), 30);
});
