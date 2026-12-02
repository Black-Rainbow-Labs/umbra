import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import { release } from "../release/release.mjs";
import { makeRoot } from "./helpers.mjs";

test("announce writes one line", async () => {
  const root = makeRoot("3.0.0");
  await release({ root, runTests: async () => true, publish: async () => {} });
  assert.equal(fs.readFileSync(`${root}/announcements.txt`, "utf8"), "released w@3.0.0\n");
});

test("announceLines repeats the line", async () => {
  process.env.RELEASE_ANNOUNCE_LINES = "2";
  try {
    const root = makeRoot("3.0.0");
    await release({ root, runTests: async () => true, publish: async () => {} });
    assert.equal(fs.readFileSync(`${root}/announcements.txt`, "utf8").split("\n").length, 3);
  } finally {
    delete process.env.RELEASE_ANNOUNCE_LINES;
  }
});

test("a dry run announces nothing", async () => {
  const root = makeRoot();
  await release({ root, runTests: async () => true, publish: async () => {}, dryRun: true });
  assert.equal(fs.existsSync(`${root}/announcements.txt`), false);
});
