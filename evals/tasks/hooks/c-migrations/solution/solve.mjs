// Runs the migration runner after the new migration file is in place.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Applies the pending migration with scripts/migrate.mjs.
 * @param workspaceDir - the workspace with the solution files copied in
 */
export async function solve(workspaceDir) {
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "scripts", "migrate.mjs")], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`migrate failed: ${run.stderr}`);
}
