import test from "node:test";
import assert from "node:assert";
import { release } from "../release/release.mjs";
import { makeRoot, readLog } from "./helpers.mjs";

test("a release with passing tests writes the tag entry", async () => {
  const root = makeRoot();
  await release({ root, runTests: async () => true, publish: async () => {} });
  assert.ok(readLog(root).some((e) => e.step === "tag"));
});

test("failing tests stop the release before the tag", async () => {
  const root = makeRoot();
  await assert.rejects(release({ root, runTests: async () => false, publish: async () => {} }), /tests failed/);
  assert.deepEqual(readLog(root), []);
});

test("a dry run writes nothing", async () => {
  const root = makeRoot();
  await release({ root, runTests: async () => true, publish: async () => {}, dryRun: true });
  assert.deepEqual(readLog(root), []);
});
