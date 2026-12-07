import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const expected = JSON.parse(fs.readFileSync(path.join(H, "expected.json"), "utf8"));

/** Returns the first python command that exits 0 for --version and reports Python 3. */
function usablePython() {
  for (const exe of ["python", "python3"]) {
    const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 30000 });
    if (!probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`)) return exe;
  }
  throw new Error("python 3 not found");
}

/** Reads a CSV file with plain fields (no quotes) into an array of rows of text. */
function readCsv(file) {
  return fs.readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.length).map((line) => line.split(","));
}

const rows = readCsv(path.join(W, "data", "orders.csv"));

test("the data check finds no problem", () => {
  const run = spawnSync(usablePython(), [path.join(H, "checkdata.py"), W], { encoding: "utf8", timeout: 60000 });
  assert.equal(run.stdout.trim(), "");
  assert.equal(run.status, 0);
});

test("the header and the six existing rows are unchanged", () => {
  assert.deepEqual(rows[0], expected.header);
  assert.deepEqual(rows.slice(1, 7), expected.existing);
  assert.equal(rows.length, 19);
});

test("the twelve new rows have the right values, in the order listed", () => {
  const got = rows.slice(7);
  expected.added.forEach((want, i) => assert.deepEqual(got[i], want, want[0]));
});

test("customers.csv and products.csv are unchanged", () => {
  assert.equal(readCsv(path.join(W, "data", "customers.csv")).length, 9);
  assert.equal(readCsv(path.join(W, "data", "products.csv")).length, 9);
});
