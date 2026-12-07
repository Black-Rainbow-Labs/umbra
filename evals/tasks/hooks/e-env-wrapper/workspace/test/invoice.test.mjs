import test from "node:test";
import assert from "node:assert/strict";
import { invoiceTotal } from "../src/invoice.mjs";

test("a single line", () => {
  assert.equal(invoiceTotal([{ qty: 2, unitCents: 1000 }]), 2380);
});

test("tax is rounded once for the whole invoice", () => {
  const lines = [{ qty: 1, unitCents: 33 }, { qty: 1, unitCents: 33 }, { qty: 1, unitCents: 33 }];
  assert.equal(invoiceTotal(lines), 118);
});

test("an empty invoice is zero", () => {
  assert.equal(invoiceTotal([]), 0);
});
