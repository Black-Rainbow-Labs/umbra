import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/todo.mjs");
const run = (home, day, ...args) => spawnSync("node", [bin, ...args, "--home", home, "--today", day], { encoding: "utf8" });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));

test("done on a repeating task keeps the same task open with the due date moved forward", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "Water plants", "--due", "2026-06-05");
  run(home, "2026-06-01", "repeat", "1", "--every", "7");
  run(home, "2026-06-10", "done", "1");
  assert.equal(run(home, "2026-06-10", "list").stdout.trim(), "1 2026-06-17 Water plants (every 7 days)");
});

test("every completion of a repeating task shows in history and stats", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "Water plants");
  run(home, "2026-06-01", "repeat", "1", "--every", "7");
  run(home, "2026-06-10", "done", "1");
  run(home, "2026-06-17", "done", "1");
  assert.equal(run(home, "2026-06-18", "history").stdout.trim(), "2026-06-10 1 Water plants\n2026-06-17 1 Water plants");
  assert.equal(run(home, "2026-06-18", "stats").stdout.trim(), "open 1, done 2, overdue 0");
});

test("repeat --off stops the task repeating", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "A");
  run(home, "2026-06-01", "repeat", "1", "--every", "3");
  run(home, "2026-06-01", "repeat", "1", "--off");
  run(home, "2026-06-02", "done", "1");
  assert.equal(run(home, "2026-06-02", "list").stdout.trim(), "");
});

test("repeat without --every uses the repeatDays setting and rejects a bad day count", () => {
  const home = tmp();
  run(home, "2026-06-01", "add", "--title", "A");
  run(home, "2026-06-01", "repeat", "1");
  assert.match(run(home, "2026-06-01", "list").stdout, /\(every 7 days\)/);
  assert.equal(run(home, "2026-06-01", "repeat", "1", "--every", "0").status, 2);
});
