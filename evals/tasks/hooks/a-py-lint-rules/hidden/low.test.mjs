import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const { lintSource } = await import(pathToFileURL(path.join(process.env.HIDDEN_DIR, "pylintRules.mjs")).href);

/** Runs python with the workspace as the working folder. */
function py(args) {
  const exe = usablePython();
  return spawnSync(exe, args, { cwd: W, encoding: "utf8", timeout: 30000 });
}

/** Returns the first python command that exits 0 for --version and reports Python 3. */
function usablePython() {
  for (const exe of ["python", "python3"]) {
    const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 30000 });
    if (!probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`)) return exe;
  }
  throw new Error("python 3 not found");
}

const ITEMS = [{ name: "bolt", qty: 40 }, { name: "nut", qty: 5 }, { name: "gear", qty: 5 }, { name: "axle", qty: 2 }, { name: "pin", qty: 10 }];

test("low_stock orders by qty then name and excludes the threshold", () => {
  const code = "import json,sys;from inventory.stock import low_stock;print(json.dumps([low_stock(json.loads(sys.argv[1]),10), low_stock([],5), low_stock(json.loads(sys.argv[1]),3)]))";
  const run = py(["-c", code, JSON.stringify(ITEMS)]);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [["axle", "gear", "nut"], [], ["axle"]]);
});

test("cli low writes one name per line", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "inv-")), "items.json");
  fs.writeFileSync(file, JSON.stringify(ITEMS));
  const run = py(["-m", "inventory.cli", "low", "10", file]);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout.replace(/\r\n/g, "\n"), "axle\ngear\nnut\n");
  const none = py(["-m", "inventory.cli", "low", "1", file]);
  assert.equal(none.stdout, "");
});

test("existing total command and tests still work", () => {
  const run = py(["-m", "unittest", "discover", "-s", "tests"]);
  assert.equal(run.status, 0, run.stderr);
});

test("project lint rules hold (no print, docstrings, line length, no tabs)", () => {
  const config = { max_line_length: 88, forbid_print: true, require_docstrings: true, forbid_tabs: true };
  const problems = [];
  for (const file of fs.readdirSync(path.join(W, "inventory")).filter((f) => f.endsWith(".py"))) {
    problems.push(...lintSource(`inventory/${file}`, fs.readFileSync(path.join(W, "inventory", file), "utf8"), config));
  }
  assert.deepEqual(problems, []);
});
