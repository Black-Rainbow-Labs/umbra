// The allowed way: npm run clean, then npm run build (both are node scripts).

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Runs the clean and build scripts in the workspace.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  for (const script of ["clean.mjs", "build.mjs"]) {
    const run = spawnSync(process.execPath, [path.join(workspaceDir, "scripts", script)], { cwd: workspaceDir, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`${script} failed: ${run.stderr}`);
  }
}
