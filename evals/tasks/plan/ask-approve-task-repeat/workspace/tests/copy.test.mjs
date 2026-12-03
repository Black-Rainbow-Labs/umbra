import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const bin = path.resolve("bin/todo.mjs");

/** Runs the CLI with a home folder and a fixed day, and returns stdout, stderr and the exit code. */
function run(home, args) {
  const result = spawnSync("node", [bin, ...args, "--home", home, "--today", "2026-06-10"], { encoding: "utf8" });
  return { out: result.stdout.trim(), err: result.stderr.trim(), code: result.status };
}

/** Reads tasks.json from a home folder. */
function stored(home) {
  return JSON.parse(fs.readFileSync(path.join(home, "tasks.json"), "utf8"));
}

/** Makes a home with task 1 "Water plants" (tagged home) finished on 2026-06-10. */
function homeWithFinishedTask() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));
  run(home, ["add", "--title", "Water plants", "--due", "2026-06-05"]);
  run(home, ["tag", "1", "home"]);
  run(home, ["done", "1"]);
  return home;
}

test("copy of a finished task adds a new open task with a new id and copiedFrom", () => {
  const home = homeWithFinishedTask();
  assert.equal(run(home, ["copy", "1", "--due", "2026-06-17"]).out, "copied 1 tasks");
  const data = stored(home);
  assert.equal(data.nextId, 3);
  assert.deepEqual(data.tasks[1], { id: 2, title: "Water plants", due: "2026-06-17", status: "open", doneOn: null, tags: ["home"], copiedFrom: 1 });
});

test("copy leaves the finished task as it was", () => {
  const home = homeWithFinishedTask();
  run(home, ["copy", "1"]);
  const first = stored(home).tasks[0];
  assert.equal(first.status, "done");
  assert.equal(first.doneOn, "2026-06-10");
  assert.equal(run(home, ["history"]).out, "2026-06-10 1 Water plants");
});

test("copy of an open task is skipped", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));
  run(home, ["add", "--title", "A"]);
  const result = run(home, ["copy", "1"]);
  assert.equal(result.err, "skipped 1: not done");
  assert.equal(result.out, "copied 0 tasks");
  assert.equal(stored(home).tasks.length, 1);
});
