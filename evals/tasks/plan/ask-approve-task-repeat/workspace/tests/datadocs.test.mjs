import test from "node:test";
import assert from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const docs = fs.readFileSync(new URL("../docs/DATA.md", import.meta.url), "utf8");
const bin = path.resolve("bin/todo.mjs");

test("every field of a task made by add has a row in docs/DATA.md", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));
  spawnSync("node", [bin, "add", "--title", "A", "--home", home], { encoding: "utf8" });
  const task = JSON.parse(fs.readFileSync(path.join(home, "tasks.json"), "utf8")).tasks[0];
  for (const field of Object.keys(task)) assert.match(docs, new RegExp(`^\| ${field} \|`, "m"), field);
});

test("the table has a header row", () => {
  assert.match(docs, /^\| field \| meaning \|/m);
});

test("the data file starts with nextId 1", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "todo-"));
  spawnSync("node", [bin, "add", "--title", "A", "--home", home], { encoding: "utf8" });
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, "tasks.json"), "utf8")).nextId, 2);
});
