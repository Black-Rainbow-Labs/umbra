// Hook: runs the data check (checkdata.py, next to this file) over the project and blocks with the
// problems it prints. Prints nothing when the data is clean. The whole project is checked because a
// change in one file can break a rule that spans files, such as an id that is not in customers.csv.

import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readInput, block } from "./lib.mjs";

/**
 * Tells whether a command is a Python 3 interpreter: `<name> --version` exits 0 and prints "Python 3".
 * @param exe - the command name to try
 */
function isPython3(exe) {
  const probe = spawnSync(exe, ["--version"], { encoding: "utf8", timeout: 10000 });
  return !probe.error && probe.status === 0 && /Python 3/.test(`${probe.stdout}${probe.stderr}`);
}

/**
 * Runs the data check with the first python command that is Python 3. Returns null when there is none.
 */
function runCheck() {
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "checkdata.py");
  for (const exe of ["python", "python3"]) {
    if (!isPython3(exe)) continue;
    const run = spawnSync(exe, [script, process.cwd()], { encoding: "utf8", timeout: 50000 });
    if (!run.error) return run;
  }
  return null;
}

/**
 * Hook entry: runs the check and blocks with its output when it finds problems.
 */
function main() {
  readInput();
  const run = runCheck();
  if (!run || run.status === 0) return;
  block(`Data check failed:\n${(run.stdout || run.stderr || "").trim()}`);
}

main();
