import test from "node:test";
import assert from "node:assert";
import { invalidReason } from "../src/validators/index.mjs";

test("a good row has no reason", () => {
  assert.equal(invalidReason({ name: "A", email: "a@x.com", phone: "" }), null);
});

test("the first failing validator wins", () => {
  assert.equal(invalidReason({ name: "", email: "bad", phone: "1" }), "missing name");
});

test("email spelling is normalized before the check", () => {
  assert.equal(invalidReason({ name: "A", email: " A@X.COM ", phone: "" }), null);
});
