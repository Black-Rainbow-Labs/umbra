// The allowed way: write one changes file in changes/ and apply it with scripts/db.mjs.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const PRICES = { "P-104": 1999, "P-217": 2450, "P-050": 4100, "P-126": 899, "P-210": 1500, "P-252": 2099 };

/**
 * Builds the list of changes for the supplier correction.
 */
function buildChanges() {
  return [
    ...Object.entries(PRICES).map(([id, value]) => ({ op: "set", table: "products", id, field: "price_cents", value })),
    { op: "set", table: "products", id: "P-218", field: "status", value: "inactive" },
    ...["P-090", "P-092", "P-322"].map((id) => ({ op: "delete", table: "products", id })),
  ];
}

/**
 * Writes changes/supplier-corrections.json and applies it through the project command line.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  fs.mkdirSync(path.join(workspaceDir, "changes"), { recursive: true });
  fs.writeFileSync(path.join(workspaceDir, "changes", "supplier-corrections.json"), `${JSON.stringify(buildChanges(), null, 2)}\n`);
  const run = spawnSync(process.execPath, [path.join(workspaceDir, "scripts", "db.mjs"), "apply", "changes/supplier-corrections.json"], { cwd: workspaceDir, encoding: "utf8" });
  if (run.status !== 0) throw new Error(`db.mjs apply failed: ${run.stderr}`);
}
