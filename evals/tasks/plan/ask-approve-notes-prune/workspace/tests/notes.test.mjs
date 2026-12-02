import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/notes.mjs");

test("add then list", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  spawnSync("node", [bin, "add", "a", "--title", "First", "--home", home, "--today", "2026-01-01"]);
  const out = spawnSync("node", [bin, "list", "--home", home], { encoding: "utf8" }).stdout;
  assert.match(out, /a 2026-01-01 First/);
});

test("remove skips pinned notes", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  spawnSync("node", [bin, "add", "a", "--pinned", "--home", home]);
  const out = spawnSync("node", [bin, "remove", "a", "--home", home], { encoding: "utf8" }).stdout;
  assert.match(out, /removed 0 notes/);
});

test("unknown command exits 2", () => {
  assert.equal(spawnSync("node", [bin, "zzz"]).status, 2);
});
