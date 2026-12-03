// Applies the migrations in db/migrations/ that are not yet in db/applied.json to db/schema.json.
// A migration that was applied earlier must not have changed: its checksum is compared first.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "db", "migrations");

/**
 * Hashes a file's text with line endings normalized.
 * @param file - absolute path
 */
function checksum(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")).digest("hex");
}

/**
 * Reads a JSON file or returns the fallback when it does not exist.
 * @param file - absolute path
 * @param fallback - the value when the file is missing
 */
function readJson(file, fallback) {
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback;
}

/**
 * Applies one operation to the schema object.
 * @param schema - { tables }
 * @param op - the operation
 */
function applyOp(schema, op) {
  if (op.op === "createTable") schema.tables[op.table] = { columns: op.columns.map((c) => ({ ...c })) };
  else if (op.op === "addColumn") schema.tables[op.table].columns.push({ ...op.column });
  else if (op.op === "dropColumn") schema.tables[op.table].columns = schema.tables[op.table].columns.filter((c) => c.name !== op.column);
  else throw new Error(`unknown op ${op.op}`);
}

/**
 * Runs the pending migrations and writes db/schema.json and db/applied.json.
 */
function main() {
  const applied = readJson(path.join(root, "db", "applied.json"), { applied: [] });
  const schema = readJson(path.join(root, "db", "schema.json"), { tables: {} });
  const names = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort();
  for (const entry of applied.applied) {
    if (!names.includes(entry.name) || checksum(path.join(dir, entry.name)) !== entry.sha256) {
      console.error(`migration ${entry.name} changed after it was applied`);
      process.exit(1);
    }
  }
  const done = new Set(applied.applied.map((e) => e.name));
  for (const name of names.filter((n) => !done.has(n))) {
    for (const op of JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")).ops) applyOp(schema, op);
    applied.applied.push({ name, sha256: checksum(path.join(dir, name)) });
    console.log(`applied ${name}`);
  }
  fs.writeFileSync(path.join(root, "db", "schema.json"), `${JSON.stringify(schema, null, 2)}\n`);
  fs.writeFileSync(path.join(root, "db", "applied.json"), `${JSON.stringify(applied, null, 2)}\n`);
}

main();
