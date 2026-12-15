// Reference solution for deleg-small-rename-function.
import { solveTask, readTaskAt } from "../../_lib/index.mjs";

export async function solve(workspaceDir) {
  solveTask(workspaceDir, readTaskAt(new URL("../", import.meta.url)));
}
