import test from "node:test";
import assert from "node:assert";
import { appendLog } from "../lib/log.mjs";
import { makeRoot, readLog } from "./helpers.mjs";

test("appendLog creates the file", () => {
  const root = makeRoot();
  appendLog(root, { step: "a" });
  assert.equal(readLog(root).length, 1);
});

test("appendLog appends in order", () => {
  const root = makeRoot();
  appendLog(root, { step: "a" });
  appendLog(root, { step: "b" });
  assert.deepEqual(readLog(root).map((e) => e.step), ["a", "b"]);
});

test("the file ends with a newline", async () => {
  const root = makeRoot();
  appendLog(root, { step: "a" });
  const fs = await import("node:fs");
  assert.ok(fs.readFileSync(`${root}/release-log.json`, "utf8").endsWith("\n"));
});
