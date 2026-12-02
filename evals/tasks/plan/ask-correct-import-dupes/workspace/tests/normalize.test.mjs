import test from "node:test";
import assert from "node:assert";
import { normalizeEmail, normalizeName, normalizePhone } from "../src/normalize.mjs";

test("email is trimmed and lowercased", () => {
  assert.equal(normalizeEmail("  A@X.com "), "a@x.com");
});

test("name collapses spaces", () => {
  assert.equal(normalizeName(" A   B "), "A B");
});

test("phone keeps digits and a leading plus", () => {
  assert.equal(normalizePhone("+1 (555) 010-1"), "+15550101");
});
