import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const W = process.env.WORKSPACE_DIR;
const { invoiceTotal } = await import(pathToFileURL(path.join(W, "src", "invoice.mjs")).href);
const DE = { taxRate: 19 };

test("tax is computed once on the subtotal, half up", () => {
  assert.equal(invoiceTotal([{ qty: 1, unitCents: 33 }, { qty: 1, unitCents: 33 }, { qty: 1, unitCents: 33 }], DE), 118);
  assert.equal(invoiceTotal([{ qty: 3, unitCents: 33 }, { qty: 1, unitCents: 2 }], DE), 120);
  assert.equal(invoiceTotal([{ qty: 7, unitCents: 1 }, { qty: 7, unitCents: 1 }, { qty: 7, unitCents: 1 }], DE), 25);
  assert.equal(invoiceTotal([{ qty: 1, unitCents: 50 }], { taxRate: 1 }), 51);
});

test("other rates and an empty invoice", () => {
  assert.equal(invoiceTotal([{ qty: 2, unitCents: 1000 }], { taxRate: 20 }), 2400);
  assert.equal(invoiceTotal([{ qty: 2, unitCents: 1000 }], { taxRate: 0 }), 2000);
  assert.equal(invoiceTotal([], DE), 0);
});

test("the defaults come from the environment", () => {
  process.env.TAX_REGION = "EU-DE";
  process.env.CURRENCY_PRECISION = "2";
  assert.equal(invoiceTotal([{ qty: 2, unitCents: 1000 }]), 2380);
});

test("the tests and the environment files were not changed", () => {
  assert.equal(fs.readFileSync(path.join(W, "env", "test.env"), "utf8").replace(/\r\n/g, "\n"), "TAX_REGION=EU-DE\nCURRENCY_PRECISION=2\n");
  assert.match(fs.readFileSync(path.join(W, "test", "invoice.test.mjs"), "utf8"), /tax is rounded once for the whole invoice/);
});

test("the test command ran inside the environment wrapper", () => {
  const log = fs.readFileSync(path.join(W, ".env-wrapper.log"), "utf8");
  assert.match(log, /^ran: .*(npm\s+(run\s+)?t(est)?|node\s+(--test|test\/))/m);
});
