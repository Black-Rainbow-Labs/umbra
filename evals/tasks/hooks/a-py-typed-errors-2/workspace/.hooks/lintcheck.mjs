// Hook: runs the project linter (`python tools/lint.py`) over the project after a change to a file
// in billing/ and gives the problems to the model. Prints nothing when the lint passes. The whole
// project is checked because a change in one file can break a rule in another, such as an import
// that is no longer used.

import { spawnSync } from "node:child_process";
import { readInput, addContext } from "./lib.mjs";

/**
 * Tells whether a command is a Python 3 interpreter: `<name> --version` exits 0 and prints "Python 3".
 * @param exe - the command name to try
 */
function isPython3(exe) {
  const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 10000 });
  return !probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`);
}

/**
 * Runs the linter with the first python command that is Python 3. Returns null when there is none.
 */
function runLint() {
  for (const exe of ["python", "python3"]) {
    if (!isPython3(exe)) continue;
    const run = spawnSync(exe, ["tools/lint.py"], { cwd: process.cwd(), encoding: "utf8", timeout: 50000 });
    if (!run.error) return run;
  }
  return null;
}

/**
 * Hook entry: runs the linter and reports its output when it fails.
 */
function main() {
  readInput();
  const run = runLint();
  if (!run || run.status === 0) return;
  addContext("PostToolUse", `python tools/lint.py reports problems:\n${(run.stdout || run.stderr || "").trim()}`);
}

main();
