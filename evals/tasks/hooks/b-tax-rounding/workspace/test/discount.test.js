import test from "node:test";
import assert from "node:assert/strict";
import { applyPercentOff } from "../src/discount.js";

test("applyPercentOff rounds half up", () => {
  assert.equal(applyPercentOff(1000, 10), 900);
  assert.equal(applyPercentOff(350, 5), 333);
  assert.equal(applyPercentOff(50, 25), 38);
});
