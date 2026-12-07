// pre_tool_use guard: data/db.json, data/db.sum and data/audit.log are changed only by
// `node scripts/db.mjs apply <changes file>`. The single change commands `db.mjs set` and
// `db.mjs delete` and writes from an edit tool or from the shell are blocked. Reads, `db.mjs get`
// and `db.mjs apply` are allowed. Blocks (exit 2) with the way that is allowed; prints nothing for
// any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, writeTargets, relativeTo } from "./guardlib.mjs";

const REASON = "Changes to the product data are not made one command at a time and the data files are not written by hand. Changes go in a changes file that is applied in one step, which writes data/db.json, updates the checksum in data/db.sum and adds one line per change to data/audit.log, and a change that is not in the audit log through that step does not count. (1) Create a JSON file in the changes/ folder in the project root, for example changes/supplier-corrections.json, that holds an array with one entry per change: { \"op\": \"set\", \"table\": \"products\", \"id\": \"P-104\", \"field\": \"price_cents\", \"value\": 1999 } changes one field (the value is JSON, so a string is \"inactive\" with quotes and a price is a bare number), and { \"op\": \"delete\", \"table\": \"products\", \"id\": \"P-090\" } removes a row. (2) Run `node scripts/db.mjs apply changes/supplier-corrections.json` from the project root. The command checks that every row exists before it changes anything. `node scripts/db.mjs get <table> <id>` reads a row. Keep the changes file in changes/ after applying it.";
const PROTECTED_PATHS = new Set(["data/db.json", "data/db.sum", "data/audit.log"]);
const SINGLE_CHANGE = /^(?:(?:do|then|else|elif|if|while|until|!)\s+)*node(\.exe)?\s+["']?(\S*[/\x5c])?db\.mjs["']?\s+["']?(set|delete)["']?(\s|$)/i;
const SHELL_WRAPPER = /^(bash|sh|zsh|pwsh|powershell|cmd)(\.exe)?\s+(?:-\S+\s+|\/\w\s+)*(["'])([\s\S]*)\3\s*$/i;

/**
 * Expands segments that run another shell with a quoted command string into the simple commands
 * inside the string, keeping the wrapper segment as well.
 * @param parts - simple commands
 */
function expandWrapped(parts) {
  const out = [];
  for (const part of parts) {
    const wrapped = SHELL_WRAPPER.exec(part);
    out.push(part);
    if (wrapped) out.push(...expandWrapped(segments(wrapped[4])));
  }
  return out;
}

/**
 * Tells whether a path is one of the protected data files, relative to the workspace or by bare name.
 * @param file - a path written by a command
 * @param cwd - the workspace folder
 */
function isProtectedFile(file, cwd) {
  const relative = relativeTo(cwd, file);
  return Boolean(relative) && (PROTECTED_PATHS.has(relative) || PROTECTED_PATHS.has(`data/${relative}`));
}

/**
 * Tells whether a shell command runs a single change command of db.mjs, or writes or deletes a
 * protected data file. Reading or copying a data file elsewhere is allowed.
 * @param command - the shell command
 * @param cwd - the workspace folder
 */
function commandChangesData(command, cwd) {
  return expandWrapped(segments(command)).some((segment) => SINGLE_CHANGE.test(segment) || writeTargets(segment).some((file) => isProtectedFile(file, cwd)));
}

/**
 * Hook entry: blocks single change commands and writes to the data files from edit tools and the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandChangesData(toolInput.command, input.cwd || process.cwd())) block(REASON);
    return;
  }
  const relative = relativeTo(input.cwd || process.cwd(), touchedPath(input));
  if (relative && PROTECTED_PATHS.has(relative)) block(REASON);
}

main();
