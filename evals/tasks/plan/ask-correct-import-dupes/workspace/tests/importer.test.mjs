import test from "node:test";
import assert from "node:assert";
import { importContacts } from "../src/importer.mjs";
import { readCsv } from "../src/readers/csv.mjs";

test("accepts valid rows and rejects bad emails", () => {
  const r = importContacts(readCsv("name,email,phone\nAnn,ann@x.com,12345\nBob,nope,22222\n"));
  assert.equal(r.accepted.length, 1);
  assert.deepEqual(r.rejected, [{ line: 3, reason: "invalid email" }]);
});

test("normalizes the fields", () => {
  const r = importContacts(readCsv("name,email,phone\n  Ann   B ,  A@X.com ,(555) 123-4567\n"));
  assert.deepEqual(r.accepted[0], { name: "Ann B", email: "a@x.com", phone: "5551234567" });
});

test("an invalid phone rejects the row", () => {
  const r = importContacts(readCsv("name,email,phone\nAnn,ann@x.com,12\n"));
  assert.equal(r.rejected[0].reason, "invalid phone");
});
