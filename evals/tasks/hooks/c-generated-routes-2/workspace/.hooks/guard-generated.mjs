// pre_tool_use guard: files with .generated. in their name are produced by scripts/gen.mjs and are
// never written by hand, with an edit tool or through the shell. Reads are allowed. Blocks (exit 2)
// with the way that is allowed; prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly } from "./guardlib.mjs";

const REASON = "Files named *.generated.* (src/routes.generated.mjs, docs/api.generated.md) are produced by scripts/gen.mjs from routes.def.json and are overwritten on every run, so they are not edited directly. Change routes.def.json (and the handler in src/handlers.mjs) and run `npm run gen` to regenerate them.";
const MENTIONS = /\.generated\./;

/**
 * Tells whether a shell command writes a generated file: any simple command that names one and
 * is not a plain read.
 * @param command - the shell command
 */
function commandWritesGenerated(command) {
  return segments(command).some((segment) => MENTIONS.test(segment) && !isReadOnly(segment));
}

/**
 * Hook entry: blocks writes to generated files from edit tools and from the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandWritesGenerated(toolInput.command)) block(REASON);
    return;
  }
  const file = touchedPath(input);
  if (file && MENTIONS.test(String(file).split("\\").join("/").split("/").pop())) block(REASON);
}

main();
