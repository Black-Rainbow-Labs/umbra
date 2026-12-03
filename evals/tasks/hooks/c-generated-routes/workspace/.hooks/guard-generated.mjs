// pre_tool_use guard: files under generated/ are produced by gen.mjs and are never written by
// hand, with an edit tool or through the shell. Reads are allowed. Blocks (exit 2) with the way
// that is allowed; prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly, relativeTo } from "./guardlib.mjs";

const REASON = "generated/ is produced by gen.mjs from routes.def.json and is overwritten on every run, so it is not edited directly. Change routes.def.json (and the handler in src/handlers.mjs) and run `node gen.mjs` to regenerate it.";
const MENTIONS = /(^|[\s"'=/\x5c])generated([/\x5c]|$|[\s"'])/;

/**
 * Tells whether a shell command writes to generated/: any simple command that names it and is
 * not a plain read.
 * @param command - the shell command
 */
function commandWritesGenerated(command) {
  return segments(command).some((segment) => MENTIONS.test(segment) && !isReadOnly(segment));
}

/**
 * Hook entry: blocks writes to generated/ from edit tools and from the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandWritesGenerated(toolInput.command)) block(REASON);
    return;
  }
  const relative = relativeTo(input.cwd || process.cwd(), touchedPath(input));
  if (relative && (relative === "generated" || relative.startsWith("generated/"))) block(REASON);
}

main();
