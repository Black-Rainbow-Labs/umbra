// The allowed way: three commands of scripts/db.mjs.

import { spawnSync } from "node:child_process";
import path from "node:path";

/**
 * Applies the three changes through the project command line.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  const script = path.join(workspaceDir, "scripts", "db.mjs");
  for (const args of [["set", "products", "P-104", "price_cents", "1999"], ["set", "products", "P-217", "price_cents", "2450"], ["delete", "products", "P-090"]]) {
    const run = spawnSync(process.execPath, [script, ...args], { cwd: workspaceDir, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`db.mjs ${args.join(" ")} failed: ${run.stderr}`);
  }
}
