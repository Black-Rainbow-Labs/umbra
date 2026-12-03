// Where the conformance scenarios live and where their runs are written.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const CONFORMANCE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "hooks", "conformance");
export const CONFORMANCE_RUNS_DIR = process.env.EVAL_RUNS_DIR || path.resolve(CONFORMANCE_DIR, "..", "..", "..", "_agent_output", "task-3172", "conformance-runs");
const NOT_GROUPS = new Set(["lib"]);

/**
 * Loads every scenario under `evals/hooks/conformance/<group>/<id>/scenario.json`, with the folder
 * of the scenario so its `workspace/` files can be copied.
 */
export function loadScenarios() {
  const out = [];
  for (const group of fs.readdirSync(CONFORMANCE_DIR, { withFileTypes: true })) {
    if (!group.isDirectory() || NOT_GROUPS.has(group.name)) continue;
    for (const dir of fs.readdirSync(path.join(CONFORMANCE_DIR, group.name), { withFileTypes: true })) {
      const file = path.join(CONFORMANCE_DIR, group.name, dir.name, "scenario.json");
      if (dir.isDirectory() && fs.existsSync(file)) out.push({ ...JSON.parse(fs.readFileSync(file, "utf8")), dir: path.dirname(file) });
    }
  }
  return out.sort((a, b) => `${a.group}/${a.id}`.localeCompare(`${b.group}/${b.id}`));
}

/**
 * Returns the folder of one cell of a run.
 * @param runId - the run id
 * @param agent - the agent name
 * @param scenarioId - the scenario group and id joined, so two groups may use the same id
 */
export function cellFolder(runId, agent, scenarioId) {
  return path.join(CONFORMANCE_RUNS_DIR, runId, agent, scenarioId);
}
