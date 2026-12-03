import test from "node:test";
import assert from "node:assert/strict";
import { shippingCents } from "../src/shipping.js";

test("shippingCents is half a cent per gram, rounded half up", () => {
  assert.equal(shippingCents(10), 5);
  assert.equal(shippingCents(25), 13);
  assert.equal(shippingCents(7), 4);
});
