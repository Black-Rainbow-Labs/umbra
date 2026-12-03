// Hook: runs the project linter (`npm run lint`, tools/lint.mjs) over the project after a change to
// a file in src/ and gives the problems to the model. Prints nothing when the lint passes. The
// whole project is checked because a change in one file can break a rule in another, such as an
// import that is no longer used.

import { spawnSync } from "node:child_process";
import { readInput, addContext } from "./lib.mjs";

/**
 * Hook entry: runs the linter and reports its output when it fails.
 */
function main() {
  readInput();
  const run = spawnSync(process.execPath, ["tools/lint.mjs"], { cwd: process.cwd(), encoding: "utf8", timeout: 50000 });
  if (run.status === 0) return;
  addContext("PostToolUse", `npm run lint reports problems:\n${(run.stdout || run.stderr || "").trim()}`);
}

main();
