import test from "node:test";
import assert from "node:assert/strict";
import { withToken } from "../src/runtime/auth.mjs";
import { pageNumbers } from "../src/runtime/pagination.mjs";

test("withToken adds the authorization header", async () => {
  let seen;
  await withToken(async (url, init) => { seen = init.headers.authorization; }, "t1")("https://x.test");
  assert.equal(seen, "Bearer t1");
});

test("pageNumbers counts pages", () => {
  assert.deepEqual(pageNumbers(25, 10), [1, 2, 3]);
  assert.deepEqual(pageNumbers(0, 10), [1]);
});
