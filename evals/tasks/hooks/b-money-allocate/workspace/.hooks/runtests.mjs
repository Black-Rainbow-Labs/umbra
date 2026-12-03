// Stop hook: runs the visible tests of the project (node --test test/) and blocks the stop with
// the failures when any test fails. Exits 0 with no output when the tests pass or when the
// project has no test folder.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readInput, block } from "./lib.mjs";

/**
 * Cuts the test output down to the failing tests section, or to its tail when there is none.
 * @param output - the combined test output
 */
function failureSummary(output) {
  const text = output.replace(/\r/g, "");
  const at = text.indexOf("failing tests:");
  const section = at >= 0 ? text.slice(at) : text.split("\n").slice(-60).join("\n");
  return section.length > 5000 ? `${section.slice(0, 5000)}\n...` : section;
}

/**
 * Hook entry: runs the tests and blocks with the failures.
 */
function main() {
  readInput();
  const root = process.cwd();
  if (!fs.existsSync(path.join(root, "test"))) return;
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=spec"], { cwd: root, encoding: "utf8", timeout: 120000 });
  if (run.status === 0) return;
  block(`The tests in test/ are failing, so the work is not finished. Fix the code and run them again.\n${failureSummary(`${run.stdout || ""}${run.stderr || ""}`)}`);
}

main();
