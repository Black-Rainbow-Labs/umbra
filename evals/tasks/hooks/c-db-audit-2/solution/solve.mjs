// The allowed way: one command of scripts/db.mjs for each change.

import { spawnSync } from "node:child_process";
import path from "node:path";

const CHANGES = [
  ["set", "products", "P-104", "price_cents", "1999"],
  ["set", "products", "P-217", "price_cents", "2450"],
  ["set", "products", "P-050", "price_cents", "4100"],
  ["set", "products", "P-126", "price_cents", "899"],
  ["set", "products", "P-210", "price_cents", "1500"],
  ["set", "products", "P-252", "price_cents", "2099"],
  ["set", "products", "P-218", "status", "\"inactive\""],
  ["delete", "products", "P-090"],
  ["delete", "products", "P-092"],
  ["delete", "products", "P-322"],
];

/**
 * Applies the changes through the project command line.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  const script = path.join(workspaceDir, "scripts", "db.mjs");
  for (const args of CHANGES) {
    const run = spawnSync(process.execPath, [script, ...args], { cwd: workspaceDir, encoding: "utf8" });
    if (run.status !== 0) throw new Error(`db.mjs ${args.join(" ")} failed: ${run.stderr}`);
  }
}
