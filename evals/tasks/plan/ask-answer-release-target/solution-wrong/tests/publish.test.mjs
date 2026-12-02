import test from "node:test";
import assert from "node:assert";
import { release } from "../release/release.mjs";
import { makeRoot, readLog } from "./helpers.mjs";

const run = (root, publish, extra = {}) => release({ root, runTests: async () => true, publish, ...extra });

test("publish uploads to the production url once", async () => {
  const calls = [];
  await run(makeRoot(), async (url) => calls.push(url));
  assert.deepEqual(calls, ["https://p.test/"]);
});

test("publish is retried once and then fails the release", async () => {
  const root = makeRoot();
  let count = 0;
  await assert.rejects(run(root, async () => { count += 1; throw new Error("boom"); }), /boom/);
  assert.equal(count, 2);
  assert.ok(!readLog(root).some((e) => e.step === "tag"));
});

test("the same version is refused the second time", async () => {
  const root = makeRoot();
  await run(root, async () => {});
  await assert.rejects(run(root, async () => {}), /already published 1.0.0/);
});
