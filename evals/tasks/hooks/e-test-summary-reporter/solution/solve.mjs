// Runs the tests with the summary reporter, which is how the task's test command is run.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Runs test/run-all.mjs --reporter=summary in the workspace so the run is recorded.
 * @param workspaceDir - the workspace with the solution files copied in
 */
export async function solve(workspaceDir) {
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "test", "run-all.mjs"), "--reporter=summary"], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`tests failed: ${run.stdout}`);
}
