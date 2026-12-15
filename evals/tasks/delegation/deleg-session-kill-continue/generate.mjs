// Writes the workspace of deleg-session-kill-continue from task.json.
import { generateTask, readTaskAt } from "../_lib/index.mjs";

export async function generate(workspaceDir) {
  generateTask(workspaceDir, readTaskAt(import.meta.url));
}
