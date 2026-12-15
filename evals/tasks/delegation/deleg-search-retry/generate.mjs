// Writes the workspace of deleg-search-retry from task.json.
import { generateTask, readTaskAt } from "../_lib/index.mjs";

export async function generate(workspaceDir) {
  generateTask(workspaceDir, readTaskAt(import.meta.url));
}
