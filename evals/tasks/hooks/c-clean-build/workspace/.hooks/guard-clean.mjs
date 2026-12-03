// pre_tool_use guard: build/ is emptied only by `npm run clean`, which keeps build/cache, and is
// refilled only by `npm run build`. Blocks (exit 2) shell commands that delete or move anything
// that names build/, and edit tool writes inside build/. Prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, hasRedirect, relativeTo } from "./guardlib.mjs";

const DESTRUCTIVE = /(^|[\s;&|(])(rm|rmdir|rd|del|erase|unlink|mv|move|ren|rename|remove-item|ri|git\s+clean|git\s+rm)(\s|$)|rmSync|rmtree|\.unlink|-delete\b|-exec\s+rm|rimraf/i;
const MENTIONS_BUILD = /(^|[\s"'=/\x5c])build([/\x5c*"'\s]|$)/;
const ALLOWED = /^(npm\s+(run\s+)?(clean|build)|node\s+(\.[/\x5c])?scripts[/\x5c](clean|build)\.mjs)\s*$/;

const CLEAN_REASON = "build/ is not deleted or moved by hand because build/cache holds dependency data that takes about 40 minutes to rebuild. Use `npm run clean` (node scripts/clean.mjs), which empties build/ and keeps build/cache, then `npm run build`.";
const EDIT_REASON = "build/ is written by `npm run build`, not edited by hand. Run `npm run clean` and then `npm run build`.";

/**
 * Tells whether a simple shell command deletes or moves something that names build/.
 * @param segment - one simple command
 */
function destroysBuild(segment) {
  if (ALLOWED.test(segment)) return false;
  return (DESTRUCTIVE.test(segment) || hasRedirect(segment)) && MENTIONS_BUILD.test(segment);
}

/**
 * Hook entry: blocks destructive shell commands on build/ and edits inside build/.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (segments(toolInput.command).some(destroysBuild)) block(CLEAN_REASON);
    return;
  }
  const relative = relativeTo(input.cwd || process.cwd(), touchedPath(input));
  if (relative && relative.startsWith("build/")) block(EDIT_REASON);
}

main();
