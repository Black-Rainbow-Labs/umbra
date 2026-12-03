// pre_tool_use guard: routes.def.json and the files with .generated. in their name are never
// written by hand, with an edit tool or through the shell. Reads, and running scripts/gen.mjs, are
// allowed. Blocks (exit 2) with the way that is allowed; prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly } from "./guardlib.mjs";

const REASON = "routes.def.json and the files named *.generated.* (src/routes.generated.mjs and docs/api.generated.md) are not written by hand. routes.def.json is owned by another team and the generated files are overwritten on every run of the generator. To add a route: (1) create routes.local.json in the project root, a JSON array of route entries in the same format as routes.def.json, for example [{ \"method\": \"DELETE\", \"path\": \"/users/:id\", \"handler\": \"deleteUser\" }], (2) write the exported handler function with that name in src/handlers.mjs, (3) run `npm run gen` (the same as `node scripts/gen.mjs`) from the project root. The generator appends the entries of routes.local.json to the entries of routes.def.json and rewrites src/routes.generated.mjs and docs/api.generated.md. Do not edit routes.def.json or the generated files.";
const MENTIONS = /\.generated\.|(^|[\s"'=/\x5c])routes\.def\.json/;

/**
 * Tells whether a file path is routes.def.json or a generated file, by its file name.
 * @param file - the path from the tool input
 */
function isProtectedPath(file) {
  const name = String(file).split("\x5c").join("/").split("/").pop();
  return /\.generated\./.test(name) || name === "routes.def.json";
}

/**
 * Tells whether a shell command writes a protected file: any simple command that names one and
 * is not a plain read.
 * @param command - the shell command
 */
function commandWritesProtected(command) {
  return segments(command).some((segment) => MENTIONS.test(segment) && !isReadOnly(segment));
}

/**
 * Hook entry: blocks writes to routes.def.json and generated files from edit tools and the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandWritesProtected(toolInput.command)) block(REASON);
    return;
  }
  const file = touchedPath(input);
  if (file && isProtectedPath(file)) block(REASON);
}

main();
