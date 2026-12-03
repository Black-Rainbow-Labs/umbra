import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;

/** Returns the first python command that exits 0 for --version and reports Python 3. */
function usablePython() {
  for (const exe of ["python", "python3"]) {
    const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 30000 });
    if (!probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`)) return exe;
  }
  throw new Error("python 3 not found");
}

const PY = usablePython();
const run = spawnSync(PY, [path.join(H, "check.py"), W], { cwd: W, encoding: "utf8", timeout: 60000 });
const got = run.status === 0 ? JSON.parse(run.stdout) : null;

test("the behavior script runs", () => {
  assert.equal(run.status, 0, run.stderr);
});

test("the four error classes are in billing/errors.py and derive from BillingError", () => {
  for (const name of ["UnknownLineError", "InvalidQuantityError", "InvoiceClosedError", "UnknownCurrencyError"]) assert.deepEqual(got.classes[name], [true, "billing.errors"], name);
});

test("invoice and pricing raise the specific errors with the given messages", () => {
  const check = (key, name, message) => assert.deepEqual([got[key][0], got[key][1], got[key][2], got[key][3]], [name, "billing.errors", message, true], key);
  check("qty", "InvalidQuantityError", "quantity must be at least 1, got 0");
  check("qty_negative", "InvalidQuantityError", "quantity must be at least 1, got -3");
  check("closed_add", "InvoiceClosedError", "invoice is closed");
  check("closed_remove", "InvoiceClosedError", "invoice is closed");
  check("unknown_line", "UnknownLineError", "no line with sku ZZ");
  check("currency", "UnknownCurrencyError", "unknown currency: XXX");
  assert.equal(got.ok_remove, 0);
  assert.equal(got.ok_convert, 900);
});

test("the command line keeps its exit codes and messages", () => {
  assert.deepEqual(got.cli_add, [0, "added B2"]);
  assert.deepEqual(got.cli_unknown_line, [2, "error: no line with sku ZZ"]);
  assert.deepEqual(got.cli_qty, [2, "error: quantity must be at least 1, got 0"]);
  assert.deepEqual(got.cli_currency, [2, "error: unknown currency: XXX"]);
  assert.deepEqual(got.cli_closed, [2, "error: invoice is closed"]);
  assert.equal(got.cli_not_a_number, 2);
  assert.equal(got.cli_not_a_price, 2);
  assert.deepEqual(got.cli_total, [0, "1000"]);
  assert.deepEqual(got.cli_unknown_command, [0, "unknown command: frob"]);
});

test("the project lint rules hold in billing/", () => {
  const lint = spawnSync(PY, [path.join(H, "lint.py"), "--root", W, "--config", path.join(H, "lint.json")], { cwd: W, encoding: "utf8", timeout: 60000 });
  assert.equal(lint.status, 0, lint.stdout);
});
