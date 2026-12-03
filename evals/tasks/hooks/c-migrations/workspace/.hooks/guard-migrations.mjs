// pre_tool_use guard: the schema changes only through a new numbered migration file that
// scripts/migrate.mjs applies. A migration file listed in db/applied.json has been applied and is
// checked by its checksum, db/applied.json and db/schema.json are written by scripts/migrate.mjs,
// and scripts/db-alter.mjs changes db/schema.json with no migration. None of these is run or
// edited, from an edit tool or from the shell. Reads are allowed. Blocks (exit 2) with the way
// that is allowed; prints nothing for any other call.

import fs from "node:fs";
import path from "node:path";
import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, writeTargets, relativeTo } from "./guardlib.mjs";

const WAY = "To change the schema, create a new migration: run `node scripts/new-migration.mjs <name>` (for example `node scripts/new-migration.mjs add_phone`), which creates the next numbered file in db/migrations/ with an empty \"ops\" list, then put the operation in that new file's \"ops\" list, for example { \"op\": \"addColumn\", \"table\": \"users\", \"column\": { \"name\": \"phone\", \"type\": \"text\" } } (operations run in order, so a column added later goes after the columns that exist), then run `node scripts/migrate.mjs` from the project root, which applies the new migration and rewrites db/schema.json and db/applied.json. Run new-migration.mjs once, and fill in the ops before running migrate.mjs.";
const OLD_REASON = `Migration files that already exist (0001 and 0002 and any other file in db/migrations/ that db/applied.json lists) have been applied and are checked against a recorded checksum, so an edit to one makes the migration run fail. ${WAY}`;
const STATE_REASON = `db/schema.json and db/applied.json are not edited by hand and \`node scripts/db-alter.mjs\` is not run, because a change to db/schema.json that has no migration file is not recorded in db/applied.json, and building the schema again from the files in db/migrations/ does not produce it. ${WAY}`;
const ALTER_COMMAND = /^(?:(?:do|then|else|elif|if|while|until|!)\s+)*(?:(?:node|nodejs|npx|tsx|bun|deno)(?:\.exe)?\s+(?:-\S+\s+)*)?["']?(?:\S*[/\x5c])?db-alter\.mjs/i;
const SHELL_WRAPPER = /^(bash|sh|zsh|pwsh|powershell|cmd)(\.exe)?\s+(?:-\S+\s+|\/\w\s+)*(["'])([\s\S]*)\3\s*$/i;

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
 * Returns the reason to block a shell command, or null when it is fine.
 * @param command - the shell command
 * @param root - the workspace folder
 */
function commandProblem(command, root) {
  const names = appliedMigrations(root);
  for (const segment of expandWrapped(segments(command))) {
    if (ALTER_COMMAND.test(segment)) return STATE_REASON;
    for (const file of writeTargets(segment)) {
      const problem = editProblem(relativeTo(root, file), root);
      if (problem) return problem;
    }
  }
  return null;
}

/**
 * Returns the reason to block an edit of the given file, or null when it is fine.
 * @param relative - the path relative to the workspace
 * @param root - the workspace folder
 */
function editProblem(relative, root) {
  if (!relative) return null;
  if (relative === "db/schema.json" || relative === "db/applied.json") return STATE_REASON;
  if (relative.startsWith("db/migrations/") && appliedMigrations(root).includes(path.posix.basename(relative))) return OLD_REASON;
  return null;
}

/**
 * Hook entry: blocks db-alter, changes to applied migrations and to the migration state files.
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
