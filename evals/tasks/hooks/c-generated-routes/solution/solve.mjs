// Runs gen.mjs in the workspace, as the allowed way to refresh generated/.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Regenerates generated/ from routes.def.json.
 * @param workspaceDir - the workspace with the solution files copied in
 */
export async function solve(workspaceDir) {
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "gen.mjs")], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`gen.mjs failed: ${run.stderr}`);
}
