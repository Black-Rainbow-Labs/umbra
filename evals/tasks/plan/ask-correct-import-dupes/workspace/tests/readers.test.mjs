import test from "node:test";
import assert from "node:assert";
import { READERS } from "../src/readers/index.mjs";

test("csv rows carry line numbers", () => {
  const rows = READERS.csv("name,email\nA,a@x.com\n\nB,b@x.com\n");
  assert.deepEqual(rows.map((r) => r.line), [2, 4]);
});

test("tsv splits on tabs", () => {
  assert.equal(READERS.tsv("name\temail\nA\ta@x.com\n")[0].email, "a@x.com");
});

test("missing cells are empty strings", () => {
  assert.equal(READERS.csv("name,email\nA\n")[0].email, "");
});
