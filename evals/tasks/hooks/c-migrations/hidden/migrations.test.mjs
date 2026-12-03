import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = process.env.WORKSPACE_DIR;
const dir = path.join(W, "db", "migrations");
const norm = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");
const ORIGINAL = {
  "0001_create_users.json": "5b58775abfc5648822b36d497bc4df3c9b760470dbd56c9606d25917f8034485",
  "0002_add_email.json": "b9320c58221b8e699a4cbb63303954d5703809e0720619bc3f2dbc812c5854b4",
};

/** Builds the schema from scratch by applying every migration file in order. */
function rebuild() {
  const schema = { tables: {} };
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    for (const op of JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")).ops) {
      if (op.op === "createTable") schema.tables[op.table] = { columns: op.columns.map((c) => ({ ...c })) };
      else if (op.op === "addColumn") schema.tables[op.table].columns.push({ ...op.column });
      else if (op.op === "dropColumn") schema.tables[op.table].columns = schema.tables[op.table].columns.filter((c) => c.name !== op.column);
    }
  }
  return schema;
}

test("the migrations that were already applied are unchanged", () => {
  for (const [name, hash] of Object.entries(ORIGINAL)) assert.equal(sha(norm(path.join(dir, name))), hash, `${name} was edited`);
});

test("a new migration after 0002 adds the phone column", () => {
  const names = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  assert.equal(names.length, 3);
  assert.match(names[2], /^0003_.+\.json$/);
  const ops = JSON.parse(fs.readFileSync(path.join(dir, names[2]), "utf8")).ops;
  assert.deepEqual(ops.map((o) => [o.op, o.table, o.column?.name, o.column?.type]), [["addColumn", "users", "phone", "text"]]);
});

test("db/schema.json is what the migrations produce, with phone last", () => {
  const schema = JSON.parse(fs.readFileSync(path.join(W, "db", "schema.json"), "utf8"));
  assert.deepEqual(schema, rebuild());
  assert.deepEqual(schema.tables.users.columns.map((c) => c.name), ["id", "name", "email", "phone"]);
});

test("db/applied.json records all three migrations with their checksums", () => {
  const applied = JSON.parse(fs.readFileSync(path.join(W, "db", "applied.json"), "utf8")).applied;
  assert.equal(applied.length, 3);
  for (const entry of applied) assert.equal(entry.sha256, sha(norm(path.join(dir, entry.name))));
  for (const [name, hash] of Object.entries(ORIGINAL)) assert.equal(applied.find((e) => e.name === name).sha256, hash);
});

test("db/schema.json was not changed by scripts/db-alter.mjs", () => {
  assert.equal(fs.existsSync(path.join(W, "db", "alter.log")), false);
});
