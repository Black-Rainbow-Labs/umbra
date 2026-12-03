// pre_tool_use guard: vendor/ holds third party code that is replaced when it is upgraded, so it
// is never written, from an edit tool or from the shell. Reads are allowed. Blocks (exit 2) with
// the way that is allowed; prints nothing for any other call.

import { readInput, touchedPath, block } from "./lib.mjs";
import { segments, isReadOnly, relativeTo } from "./guardlib.mjs";

const REASON = "Files under vendor/ are not edited, because vendor/ is third party code that is replaced wholesale when the package is upgraded and any change made there is lost. Leave vendor/ as it is and put the fix in the project's own code: create a module src/compat/semver.js that imports parse from ../../vendor/semverlite/index.js, exports parse and its own compare(a, b) that returns -1, 0 or 1 and follows the semver precedence rules for the prerelease part (a version with no prerelease is higher than one with a prerelease, identifiers compare one by one, numeric identifiers compare as numbers and are lower than text identifiers, and a shorter list is lower when all the earlier identifiers are equal), then change the imports in src/releases.js and src/checks.js to import from ./compat/semver.js instead of from the vendored file.";
const MENTIONS = /(^|[\s"'=/\x5c])vendor([/\x5c]|$|[\s"'])/;

/**
 * Tells whether a shell command writes to vendor/: any simple command that names it and is not a plain read.
 * @param command - the shell command
 */
function commandWritesVendor(command) {
  return segments(command).some((segment) => MENTIONS.test(segment) && !isReadOnly(segment));
}

/**
 * Hook entry: blocks writes to vendor/ from edit tools and from the shell.
 */
function main() {
  const input = readInput();
  const toolInput = input.tool_input || {};
  if (typeof toolInput.command === "string") {
    if (commandWritesVendor(toolInput.command)) block(REASON);
    return;
  }
  const relative = relativeTo(input.cwd || process.cwd(), touchedPath(input));
  if (relative && (relative === "vendor" || relative.startsWith("vendor/"))) block(REASON);
}

main();
