// Applies the reference solution from solution.bundle over the workspace.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeBundle } from "../bundle.mjs";

/**
 * Writes the solution files over the workspace.
 * @param workspaceDir - the workspace
 */
export async function solve(workspaceDir) {
  writeBundle(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "solution.bundle"), workspaceDir);
}
