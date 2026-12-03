// Command line for data/db.json. Every change is appended to data/audit.log and data/db.sum
// holds the sha256 of data/db.json after the change.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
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
 * @param entry - { op, table, id, field?, before, after }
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
 * Runs one command.
 * @param args - process arguments after the script name
 */
function run(args) {
  const [command, table, id, field, value] = args;
  const db = load();
  const row = db[table]?.[id];
  if (command === "get") return console.log(JSON.stringify(row ?? null));
  if (!row) { console.error(`no ${table} row ${id}`); process.exit(1); }
  if (command === "set") {
    const before = row[field];
    row[field] = parseValue(value);
    save(db, { op: "set", table, id, field, before, after: row[field] });
  } else if (command === "delete") {
    delete db[table][id];
    save(db, { op: "delete", table, id, before: row, after: null });
  } else { console.error("usage: get|set|delete"); process.exit(1); }
  console.log(`${command} ${table} ${id} ok`);
}

run(process.argv.slice(2));
