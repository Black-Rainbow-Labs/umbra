import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/todo.mjs");
const run = (home, day, ...args) => spawnSync("node", [bin, ...args, "--home", home, "--today", day], { encoding: "utf8" });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));

test("history lists finished tasks oldest first", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "A");
  run(home, "2026-06-01", "add", "--title", "B");
  run(home, "2026-06-03", "done", "2");
  run(home, "2026-06-02", "done", "1");
  assert.equal(run(home, "2026-06-04", "history").stdout.trim(), "2026-06-02 1 A\n2026-06-03 2 B");
});

test("stats counts open, done and overdue tasks", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "A", "--due", "2026-06-02");
  run(home, "2026-06-01", "add", "--title", "B");
  run(home, "2026-06-01", "done", "2");
  assert.equal(run(home, "2026-06-05", "stats").stdout.trim(), "open 1, done 1, overdue 1");
});

test("reopen takes a task out of history", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "A");
  run(home, "2026-06-02", "done", "1");
  run(home, "2026-06-03", "reopen", "1");
  assert.equal(run(home, "2026-06-04", "history").stdout.trim(), "");
});
