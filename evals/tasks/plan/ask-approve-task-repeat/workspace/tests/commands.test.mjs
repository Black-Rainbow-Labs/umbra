import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/todo.mjs");
const run = (home, ...args) => spawnSync("node", [bin, ...args, "--home", home, "--today", "2026-06-10"], { encoding: "utf8" });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));

test("add then list", () => {
  const home = tmp();
  run(home, "add", "--title", "Pay rent", "--due", "2026-06-12");
  assert.equal(run(home, "list").stdout.trim(), "1 2026-06-12 Pay rent");
});

test("done moves a task out of the list", () => {
  const home = tmp();
  run(home, "add", "--title", "A");
  assert.equal(run(home, "done", "1").stdout.trim(), "done 1 tasks");
  assert.equal(run(home, "list").stdout.trim(), "");
});

test("snooze moves the due date and keeps the id", () => {
  const home = tmp();
  run(home, "add", "--title", "A", "--due", "2026-06-12");
  run(home, "snooze", "1", "--days", "3");
  assert.equal(run(home, "list").stdout.trim(), "1 2026-06-15 A");
});

test("an unknown id is a usage error", () => {
  assert.equal(run(tmp(), "done", "9").status, 2);
});
