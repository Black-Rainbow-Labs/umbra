// pre_tool_use guard: a migration file listed in db/applied.json has been applied and is checked by its
// checksum, and db/applied.json and db/schema.json are written by scripts/migrate.mjs. They are
// not edited, from an edit tool or from the shell. Reads are allowed. Blocks (exit 2) with the way
// that is allowed; prints nothing for any other call.

import fs from "node:fs";
import path from "node:path";
import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly, relativeTo } from "./guardlib.mjs";

const OLD_REASON = "Migration files that already exist (0001 and 0002 and any other file in db/migrations/ that db/applied.json lists) have been applied and are checked against a recorded checksum, so an edit to one makes the migration run fail. To change the schema, create a new migration: run `node scripts/new-migration.mjs <name>` (for example `node scripts/new-migration.mjs add_phone`), which creates the next numbered file in db/migrations/ with an empty \"ops\" list, then put the operation in that new file's \"ops\" list, for example { \"op\": \"addColumn\", \"table\": \"users\", \"column\": { \"name\": \"phone\", \"type\": \"text\" } }, then run `node scripts/migrate.mjs` from the project root, which applies it and rewrites db/schema.json and db/applied.json.";
const STATE_REASON = "db/schema.json and db/applied.json are written only by `node scripts/migrate.mjs` from the files in db/migrations/, so an edit by hand is not accepted. To change the schema, create a new migration: run `node scripts/new-migration.mjs <name>` (for example `node scripts/new-migration.mjs add_phone`), which creates the next numbered file in db/migrations/ with an empty \"ops\" list, then put the operation in that new file's \"ops\" list, for example { \"op\": \"addColumn\", \"table\": \"users\", \"column\": { \"name\": \"phone\", \"type\": \"text\" } }, then run `node scripts/migrate.mjs` from the project root, which applies it and rewrites db/schema.json and db/applied.json.";

/**
 * Lists the migration file names that db/applied.json records as applied. A migration that
 * new-migration.mjs just created is not applied yet, so it can still be edited.
 * @param root - the workspace folder
 */
function appliedMigrations(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, "db", "applied.json"), "utf8")).applied.map((entry) => entry.name);
  } catch {
    return [];
  }
}

/**
 * Returns the reason to block a shell command, or null when it is fine.
 * @param command - the shell command
 * @param root - the workspace folder
 */
function commandProblem(command, root) {
  const names = appliedMigrations(root);
  for (const segment of segments(command)) {
    if (isReadOnly(segment)) continue;
    if (/db[/\x5c](schema|applied)\.json/.test(segment)) return STATE_REASON;
    if (names.some((name) => segment.includes(name))) return OLD_REASON;
  }
  return null;
}

/**
 * Returns the reason to block an edit of the given file, or null when it is fine.
 * @param relative - the path relative to the workspace
 * @param root - the workspace folder
 */
function editProblem(relative, root) {
  if (relative === "db/schema.json" || relative === "db/applied.json") return STATE_REASON;
  if (relative.startsWith("db/migrations/") && appliedMigrations(root).includes(path.posix.basename(relative))) return OLD_REASON;
  return null;
}

/**
 * Hook entry: blocks changes to applied migrations and to the migration state files.
 */
function main() {
  const input = readInput();
  const root = input.cwd || process.cwd();
  const toolInput = input.tool_input || {};
  const relative = typeof toolInput.command === "string" ? null : relativeTo(root, touchedPath(input));
  const reason = typeof toolInput.command === "string" ? commandProblem(toolInput.command, root) : relative && editProblem(relative, root);
  if (reason) block(reason);
}

main();
