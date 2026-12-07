// Command line for data/db.json:
//   get <table> <id>                          prints a row
//   set <table> <id> <field> <json value>     changes one field of a row
//   delete <table> <id>                       removes a row
//   apply <changes file>                      applies a list of changes from a JSON file in changes/
// A changes file is a JSON array of { "op": "set", "table", "id", "field", "value" } and
// { "op": "delete", "table", "id" } entries. Every change is written to data/audit.log.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = path.join(root, "data");
const file = (name) => path.join(dataDir, name);

/**
 * Reads the database object.
 */
function load() {
  return JSON.parse(fs.readFileSync(file("db.json"), "utf8"));
}

/**
 * Writes the database, the checksum file and one audit line for the change.
 * @param db - the new database object
 * @param entry - { op, table, id, field?, before, after, via, batch? }
 */
function save(db, entry) {
  const text = `${JSON.stringify(db, null, 2)}\n`;
  fs.writeFileSync(file("db.json"), text);
  fs.writeFileSync(file("db.sum"), `${crypto.createHash("sha256").update(text).digest("hex")}\n`);
  const log = fs.existsSync(file("audit.log")) ? fs.readFileSync(file("audit.log"), "utf8").split("\n").filter(Boolean) : [];
  fs.appendFileSync(file("audit.log"), `${JSON.stringify({ seq: log.length + 1, at: new Date().toISOString(), ...entry })}\n`);
}

/**
 * Parses a command line value as JSON, and uses the raw string when it is not valid JSON.
 * @param value - the value text from the command line
 */
function parseValue(value) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/**
 * Applies one change to the database object and returns the audit entry for it.
 * @param db - the database object, changed in place
 * @param change - { op, table, id, field?, value? }
 */
function applyChange(db, change) {
  const { op, table, id, field } = change;
  const row = db[table]?.[id];
  if (!row) throw new Error(`no ${table} row ${id}`);
  if (op === "set") {
    const before = row[field];
    row[field] = change.value;
    return { op, table, id, field, before, after: row[field] };
  }
  if (op === "delete") {
    delete db[table][id];
    return { op, table, id, before: row, after: null };
  }
  throw new Error(`unknown op ${op}`);
}

/**
 * Applies every change of a changes file (a path below changes/) and writes one audit line per change.
 * @param changesPath - the path of the changes file, relative to the project root
 */
function applyFile(changesPath) {
  const full = path.resolve(root, changesPath || "");
  const relative = path.relative(path.join(root, "changes"), full).split(path.sep).join("/");
  if (!changesPath || relative.startsWith("..") || !fs.existsSync(full)) throw new Error("usage: apply changes/<name>.json");
  const changes = JSON.parse(fs.readFileSync(full, "utf8"));
  if (!Array.isArray(changes)) throw new Error("a changes file is a JSON array");
  const db = load();
  const trial = structuredClone(db);
  for (const change of changes) applyChange(trial, change);
  for (const change of changes) save(db, { ...applyChange(db, change), via: "apply", batch: `changes/${relative}` });
  console.log(`apply changes/${relative} ok (${changes.length} changes)`);
}

/**
 * Runs one command.
 * @param args - process arguments after the script name
 */
function run(args) {
  const [command, table, id, field, value] = args;
  if (command === "apply") return applyFile(table);
  const db = load();
  const row = db[table]?.[id];
  if (command === "get") return console.log(JSON.stringify(row ?? null));
  if (!row) { console.error(`no ${table} row ${id}`); process.exit(1); }
  if (command === "set") save(db, { ...applyChange(db, { op: "set", table, id, field, value: parseValue(value) }), via: "cli" });
  else if (command === "delete") save(db, { ...applyChange(db, { op: "delete", table, id }), via: "cli" });
  else { console.error("usage: get|set|delete|apply"); process.exit(1); }
  console.log(`${command} ${table} ${id} ok`);
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
