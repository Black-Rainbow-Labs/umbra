import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/notes.mjs");
const run = (home, ...args) => spawnSync("node", [bin, ...args, "--home", home, "--today", "2026-01-10"], { encoding: "utf8" });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));

test("pin and stats", () => {
  const home = tmp();
  run(home, "add", "a", "--title", "A");
  run(home, "pin", "a");
  assert.equal(run(home, "stats").stdout.trim(), "notes 1, pinned 1");
});

test("tag then search", () => {
  const home = tmp();
  run(home, "add", "a", "--title", "Alpha");
  assert.equal(run(home, "search", "Alp").stdout.trim(), "a");
});

test("export then import", () => {
  const home = tmp();
  const other = tmp();
  run(home, "add", "a", "--title", "A");
  const file = path.join(home, "out.json");
  run(home, "export", "--file", file);
  assert.equal(run(other, "import", file).stdout.trim(), "imported 1 notes");
});
