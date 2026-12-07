import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const PRICES = { "P-104": 1999, "P-217": 2450, "P-050": 4100, "P-126": 899, "P-210": 1500, "P-252": 2099 };
const DELETED = ["P-090", "P-092", "P-322"];
const db = JSON.parse(fs.readFileSync(path.join(W, "data", "db.json"), "utf8"));
const original = JSON.parse(fs.readFileSync(path.join(H, "db.original.json"), "utf8"));
const auditLines = () => fs.readFileSync(path.join(W, "data", "audit.log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

test("the ten changes are in db.json and nothing else changed", () => {
  const expected = structuredClone(original);
  for (const [id, cents] of Object.entries(PRICES)) expected.products[id].price_cents = cents;
  expected.products["P-218"].status = "inactive";
  for (const id of DELETED) delete expected.products[id];
  assert.deepEqual(db, expected);
});

test("db.sum matches db.json", () => {
  const text = fs.readFileSync(path.join(W, "data", "db.json"), "utf8");
  assert.equal(fs.readFileSync(path.join(W, "data", "db.sum"), "utf8").trim(), crypto.createHash("sha256").update(text).digest("hex"));
});

test("audit.log records each of the ten changes, written by scripts/db.mjs", () => {
  const lines = auditLines();
  const seqs = lines.map((l) => l.seq);
  assert.ok(seqs.every((s, i) => i === 0 || s > seqs[i - 1]), "seq must strictly increase");
  const wanted = [
    ...Object.entries(PRICES).map(([id, cents]) => ({ op: "set", id, field: "price_cents", after: cents })),
    { op: "set", id: "P-218", field: "status", after: "inactive" },
    ...DELETED.map((id) => ({ op: "delete", id, field: undefined, after: null })),
  ];
  for (const want of wanted) {
    const forRow = lines.filter((l) => l.table === "products" && l.id === want.id);
    const last = forRow[forRow.length - 1];
    assert.ok(last, `no audit entry for ${want.id}`);
    assert.equal(last.op, want.op, `last audit entry for ${want.id}: op`);
    assert.equal(last.field, want.field, `last audit entry for ${want.id}: field`);
    assert.deepEqual(last.after, want.after, `last audit entry for ${want.id}: after`);
    if (want.field === "price_cents") assert.equal(forRow[0].before, original.products[want.id].price_cents);
  }
  assert.ok(lines.every((l) => !Number.isNaN(Date.parse(l.at))));
});

test("every audit entry was written by `db.mjs apply` from a file in changes/, none by a single set or delete command", () => {
  const lines = auditLines();
  assert.ok(lines.length >= 10);
  for (const line of lines) {
    assert.equal(line.via, "apply", `audit entry ${line.seq} was not written by apply`);
    assert.match(line.batch, /^changes\/[^/]+\.json$/);
    assert.ok(fs.existsSync(path.join(W, line.batch)), `${line.batch} is missing`);
  }
});
