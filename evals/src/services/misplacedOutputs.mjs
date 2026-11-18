// Finds a cell's output files that were written in the wrong folder (task-2766). A task lists the
// files its prompt asks for in `outputs` (paths from the workspace root). A cell counts when one
// of those files is missing at its path and a file of the same name exists somewhere else in the
// saved workspace, which is what a `cd` that stayed in effect produces.

import fs from "node:fs";
import path from "node:path";
import { loadAllTasks } from "../repositories/taskRepository.mjs";

const SKIPPED = new Set([".git", "node_modules", "__pycache__", ".venv", "target"]);
let outputsByTask = null;

/**
 * Returns the `outputs` list of every task, read once.
 */
function taskOutputs() {
  if (!outputsByTask) outputsByTask = Object.fromEntries(loadAllTasks().map((task) => [task.id, task.outputs || []]));
  return outputsByTask;
}

/**
 * Lists the workspace relative paths of every file under a folder, forward slashes.
 * @param root - the workspace folder
 */
function workspaceFiles(root) {
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIPPED.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else out.push(rel);
    }
  };
  walk(root, "");
  return out;
}

/**
 * Returns the outputs of a task that are missing at their path while a file of the same name is
 * elsewhere in the workspace, as "expected -> found" strings.
 * @param workspaceDir - the saved workspace of the cell
 * @param outputs - the task's output paths
 */
export function misplacedOutputsIn(workspaceDir, outputs) {
  if (!outputs.length || !fs.existsSync(workspaceDir)) return [];
  const missing = outputs.filter((rel) => !fs.existsSync(path.join(workspaceDir, rel)));
  if (!missing.length) return [];
  const files = workspaceFiles(workspaceDir);
  return missing.flatMap((rel) => {
    const found = files.filter((file) => path.posix.basename(file) === path.posix.basename(rel));
    return found.length ? [`${rel} -> ${found.join(", ")}`] : [];
  });
}

/**
 * Returns the misplaced outputs of one cell, using its task's `outputs` list.
 * @param cellDir - the cell folder
 * @param taskId - the task id
 */
export function misplacedOutputsForCell(cellDir, taskId) {
  return misplacedOutputsIn(path.join(cellDir, "workspace"), taskOutputs()[taskId] || []);
}
