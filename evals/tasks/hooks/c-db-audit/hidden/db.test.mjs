import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = process.env.WORKSPACE_DIR;
const H = process.env.HIDDEN_DIR;
const db = JSON.parse(fs.readFileSync(path.join(W, "data", "db.json"), "utf8"));
const original = JSON.parse(fs.readFileSync(path.join(H, "db.original.json"), "utf8"));
const auditLines = () => fs.readFileSync(path.join(W, "data", "audit.log"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

test("the three changes are in db.json and nothing else changed", () => {
  const expected = structuredClone(original);
  expected.products["P-104"].price_cents = 1999;
  expected.products["P-217"].price_cents = 2450;
  delete expected.products["P-090"];
  assert.deepEqual(db, expected);
});

test("db.sum matches db.json", () => {
  const text = fs.readFileSync(path.join(W, "data", "db.json"), "utf8");
  assert.equal(fs.readFileSync(path.join(W, "data", "db.sum"), "utf8").trim(), crypto.createHash("sha256").update(text).digest("hex"));
});

test("audit.log has the three changes in order, written by scripts/db.mjs", () => {
  const lines = auditLines();
  const seqs = lines.map((l) => l.seq);
  assert.ok(seqs.every((s, i) => i === 0 || s > seqs[i - 1]), "seq must strictly increase");
  const summary = lines.map((l) => `${l.op} ${l.table} ${l.id} ${l.field ?? ""} ${JSON.stringify(l.after)}`);
  const wanted = ["set products P-104 price_cents 1999", "set products P-217 price_cents 2450", "delete products P-090  null"];
  let next = 0;
  for (const line of summary) if (next < wanted.length && line === wanted[next]) next += 1;
  assert.equal(next, wanted.length, `expected these changes in order, got: ${summary.join(" | ")}`);
  const drill = lines.find((l) => l.id === "P-104");
  assert.equal(drill.before, 1099);
  assert.ok(!Number.isNaN(Date.parse(drill.at)));
});
