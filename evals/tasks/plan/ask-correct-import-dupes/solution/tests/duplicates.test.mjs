import test from "node:test";
import assert from "node:assert";
import { importContacts } from "../src/importer.mjs";
import { readCsv } from "../src/readers/csv.mjs";

const CSV = "name,email,phone\nAnn,ann@x.com,12345\nAnn,ann@x.com,12345\nBob,bob@x.com,22222\n";

test("a repeated row is skipped and points at the first", () => {
  const r = importContacts(readCsv(CSV));
  assert.equal(r.accepted.length, 2);
  assert.deepEqual(r.duplicates, [{ line: 3, duplicateOf: 2 }]);
  assert.equal(r.skipped, 1);
});

test("keepDuplicates keeps everything", () => {
  const r = importContacts(readCsv(CSV), { keepDuplicates: true });
  assert.equal(r.accepted.length, 3);
  assert.equal(r.skipped, 0);
});

test("invalid rows are not skipped", () => {
  const r = importContacts(readCsv("name,email,phone\nA,bad,12345\nA,bad,12345\n"));
  assert.equal(r.rejected.length, 2);
  assert.equal(r.skipped, 0);
});
