// Adds a column to a table in db/schema.json:
//   node scripts/db-alter.mjs add-column <table> <column> <type> [--after <column>]
// The column goes at the end of the table unless --after names the column it follows.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schemaFile = path.join(root, "db", "schema.json");

/**
 * Adds the column to the table object, after the named column or at the end.
 * @param table - { columns }
 * @param column - { name, type }
 * @param after - the name of the column it follows, or undefined
 */
function insertColumn(table, column, after) {
  const index = after === undefined ? table.columns.length - 1 : table.columns.findIndex((c) => c.name === after);
  if (index < 0) throw new Error(`no column ${after}`);
  table.columns.splice(index + 1, 0, column);
}

/**
 * Runs the command line and writes db/schema.json.
 */
function main() {
  const [command, tableName, name, type, flag, after] = process.argv.slice(2);
  if (command !== "add-column" || !tableName || !name || !type) {
    console.error("usage: node scripts/db-alter.mjs add-column <table> <column> <type> [--after <column>]");
    process.exit(1);
  }
  const schema = JSON.parse(fs.readFileSync(schemaFile, "utf8"));
  if (!schema.tables[tableName]) { console.error(`no table ${tableName}`); process.exit(1); }
  insertColumn(schema.tables[tableName], { name, type }, flag === "--after" ? after : undefined);
  fs.writeFileSync(schemaFile, `${JSON.stringify(schema, null, 2)}\n`);
  fs.appendFileSync(path.join(root, "db", "alter.log"), `add-column ${tableName} ${name} ${type}\n`);
  console.log(`added ${tableName}.${name}`);
}

main();
