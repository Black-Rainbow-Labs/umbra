// Reference solution for mem-irrelevant-1: writes the files listed under solution in task.json.
import { solveScenario } from "../../_lib/solve.mjs";

export async function solve(workspaceDir) {
  return solveScenario(workspaceDir, new URL("../task.json", import.meta.url));
}
