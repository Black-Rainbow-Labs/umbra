// Verifier for deleg-small-count-log-lines: rebuilds the answers from task.json and checks the workspace.
import { verifyTask, readTaskAt } from "../_lib/index.mjs";

export async function verify(workspaceDir) {
  return verifyTask(workspaceDir, readTaskAt(import.meta.url));
}
