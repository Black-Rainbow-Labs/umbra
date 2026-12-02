// Writes the starting repository from workspace.bundle.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeBundle } from "./bundle.mjs";

/**
 * Writes the workspace files.
 * @param workspaceDir - the folder to fill
 */
export async function generate(workspaceDir) {
  writeBundle(path.join(path.dirname(fileURLToPath(import.meta.url)), "workspace.bundle"), workspaceDir);
}
