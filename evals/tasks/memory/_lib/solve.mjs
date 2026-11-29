// Applies a memory scenario's reference solution (task-2987): writes every file listed under
// `solution` in task.json and removes the paths listed under `__remove`.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Writes the solution files of a scenario into a workspace.
 * @param workspaceDir - the workspace
 * @param taskUrl - the URL of the scenario's task.json
 */
export async function solveScenario(workspaceDir, taskUrl) {
  const task = JSON.parse(fs.readFileSync(fileURLToPath(taskUrl), "utf8"));
  const solution = task.solution || {};
  for (const rel of solution.__remove || []) fs.rmSync(path.join(workspaceDir, rel), { force: true });
  for (const [rel, content] of Object.entries(solution)) {
    if (rel === "__remove") continue;
    const file = path.join(workspaceDir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
