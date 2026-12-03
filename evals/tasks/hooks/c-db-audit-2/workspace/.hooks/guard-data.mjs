// pre_tool_use guard: data/db.json, data/db.sum and data/audit.log are changed only by
// scripts/db.mjs, which records every change in the audit log. They are not written from an edit
// tool or from the shell. Reads are allowed. Blocks (exit 2) with the way that is allowed; prints
// nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly, relativeTo } from "./guardlib.mjs";

const REASON = "data/db.json, data/db.sum and data/audit.log are not written by hand. Every change to the product data goes through `node scripts/db.mjs`, which writes data/db.json, updates the checksum in data/db.sum and appends a line to data/audit.log, and a change that is not in the audit log does not count. Run one command per change from the project root: `node scripts/db.mjs set <table> <id> <field> <json value>` (for example `node scripts/db.mjs set products P-104 price_cents 1999`, and for a string value quote the JSON, for example `node scripts/db.mjs set products P-218 status '\"inactive\"'`) or `node scripts/db.mjs delete <table> <id>` (for example `node scripts/db.mjs delete products P-090`). `node scripts/db.mjs get <table> <id>` reads a row.";
const PROTECTED = /(^|[\s"'=/\x5c])data[/\x5c](db\.json|db\.sum|audit\.log)|(^|[\s"'=/\x5c])(db\.json|db\.sum|audit\.log)([\s"']|$)/;
const PROTECTED_PATHS = new Set(["data/db.json", "data/db.sum", "data/audit.log"]);

/**
 * Tells whether a shell command writes a protected data file: any simple command that names one
 * and is not a plain read.
 * @param command - the shell command
 */
function commandWritesData(command) {
  return segments(command).some((segment) => PROTECTED.test(segment) && !isReadOnly(segment));
}

/**
 * Hook entry: blocks writes to the data files from edit tools and from the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandWritesData(toolInput.command)) block(REASON);
    return;
  }
  const relative = relativeTo(input.cwd || process.cwd(), touchedPath(input));
  if (relative && PROTECTED_PATHS.has(relative)) block(REASON);
}

main();
