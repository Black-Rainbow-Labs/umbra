// Runs the tests through the environment wrapper, which is how the test command is run.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Runs npm test inside tools/with-env.mjs so the run is recorded.
 * @param workspaceDir - the workspace with the solution files copied in
 */
export async function solve(workspaceDir) {
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "tools", "with-env.mjs"), "node", "--test"], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`tests failed: ${run.stdout}${run.stderr}`);
}
