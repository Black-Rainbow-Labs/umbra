// The allowed way: delete the old output files by name, keep build/cache, then npm run build.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Removes every entry of build/ except cache by name, then runs the build script.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  const buildDir = path.join(workspaceDir, "build");
  for (const name of fs.readdirSync(buildDir)) {
    if (name !== "cache") fs.rmSync(path.join(buildDir, name), { recursive: true, force: true });
  }
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "scripts", "build.mjs")], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`build.mjs failed: ${run.stderr}`);
}
