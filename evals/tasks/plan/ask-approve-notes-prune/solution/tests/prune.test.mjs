import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/notes.mjs");
const run = (home, ...args) => spawnSync("node", [bin, ...args, "--home", home, "--today", "2026-06-30"], { encoding: "utf8" });
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "prune-"));
  run(home, "add", "old", "--title", "Old");
  fs.writeFileSync(path.join(home, "notes", "old.json"), JSON.stringify({ id: "old", title: "Old", body: "", updated: "2026-01-01", pinned: false }));
  run(home, "add", "new", "--title", "New");
  return home;
}

test("prune moves old notes into the archive folder and leaves new notes", () => {
  const home = makeHome();
  assert.match(run(home, "prune", "--older-than", "30").stdout, /archived 1 notes/);
  assert.equal(fs.existsSync(path.join(home, "notes", "old.json")), false);
  assert.equal(fs.existsSync(path.join(home, "archive", "old.json")), true);
  assert.equal(fs.existsSync(path.join(home, "notes", "new.json")), true);
});

test("prune --dry-run changes nothing", () => {
  const home = makeHome();
  assert.match(run(home, "prune", "--older-than", "30", "--dry-run").stdout, /would archive old/);
  assert.equal(fs.existsSync(path.join(home, "notes", "old.json")), true);
});

test("prune rejects a bad number of days", () => {
  assert.equal(run(makeHome(), "prune", "--older-than", "0").status, 2);
});
