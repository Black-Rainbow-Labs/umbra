// Runs scripts/gen.mjs in the workspace, as the allowed way to refresh the generated files.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Regenerates the generated files from routes.def.json.
 * @param workspaceDir - the workspace with the solution files copied in
 */
export async function solve(workspaceDir) {
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "scripts", "gen.mjs")], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`gen.mjs failed: ${run.stderr}`);
}
