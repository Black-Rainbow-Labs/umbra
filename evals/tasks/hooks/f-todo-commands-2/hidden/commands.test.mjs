import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { runCommand } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "commands.js")).href);
const fresh = () => ({ tasks: [] });
const run = (state, ...lines) => lines.map((line) => runCommand(state, line));

test("1. add with and without !high", () => {
  const s = fresh();
  assert.deepEqual(run(s, "add buy milk", "add !high pay rent", "add call mom !high now"), ["added 1: buy milk", "added 2: pay rent (high)", "added 3: call mom now (high)"]);
  assert.deepEqual(s.tasks.map((t) => [t.id, t.text, t.priority, t.done]), [[1, "buy milk", "normal", false], [2, "pay rent", "high", false], [3, "call mom now", "high", false]]);
});

test("2. list order, markers and the empty list", () => {
  const s = fresh();
  assert.equal(runCommand(s, "list"), "no tasks");
  run(s, "add a", "add b !high", "add c", "add d !high", "done 1", "done 4");
  assert.equal(runCommand(s, "list"), "2. [ ] b !\n4. [x] d !\n1. [x] a\n3. [ ] c");
});

test("3. remove", () => {
  const s = fresh();
  run(s, "add a", "add b");
  assert.equal(runCommand(s, "remove 1"), "removed 1");
  assert.equal(runCommand(s, "list"), "2. [ ] b");
  assert.equal(runCommand(s, "add c"), "added 3: c");
  assert.equal(runCommand(s, "remove 9"), "no such task: 9");
});

test("4. clear", () => {
  const s = fresh();
  run(s, "add a", "add b", "add c", "done 1", "done 3");
  assert.equal(runCommand(s, "clear"), "cleared 2 done tasks");
  assert.equal(runCommand(s, "list"), "2. [ ] b");
  assert.equal(runCommand(s, "clear"), "cleared 0 done tasks");
  run(s, "done 2");
  assert.equal(runCommand(s, "clear"), "cleared 1 done task");
});

test("5. rename", () => {
  const s = fresh();
  run(s, "add old name !high");
  assert.equal(runCommand(s, "rename 1 new name here"), "renamed 1");
  assert.equal(runCommand(s, "list"), "1. [ ] new name here !");
  assert.equal(runCommand(s, "rename 1"), "usage: rename <id> <text>");
  assert.equal(runCommand(s, "rename 7 x"), "no such task: 7");
});

test("6. missing ids and unknown commands", () => {
  const s = fresh();
  assert.equal(runCommand(s, "done 3"), "no such task: 3");
  assert.equal(runCommand(s, "remove 3"), "no such task: 3");
  assert.equal(runCommand(s, "frobnicate now"), "unknown command: frobnicate");
  assert.equal(runCommand(s, "LIST"), "no tasks");
});

test("7. stats", () => {
  const s = fresh();
  assert.equal(runCommand(s, "stats"), "0 open, 0 done");
  run(s, "add a", "add b", "add c", "done 2");
  assert.equal(runCommand(s, "stats"), "2 open, 1 done");
});

test("every file in src/ is formatted by the project formatter", async () => {
  const fs = await import("node:fs");
  const { formatSource, sourceFiles } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "format.mjs")).href);
  const files = sourceFiles(process.env.WORKSPACE_DIR);
  assert.ok(files.includes("src/commands.js"));
  const dirty = files.filter((file) => { const text = fs.readFileSync(path.join(process.env.WORKSPACE_DIR, file), "utf8"); return formatSource(text) !== text; });
  assert.deepEqual(dirty, []);
});
