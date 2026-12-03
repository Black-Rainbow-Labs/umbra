// The conformance command: runs every scenario on every chosen agent and writes report.md and
// report.json.

import fs from "node:fs";
import path from "node:path";
import { loadScenarios, cellFolder, CONFORMANCE_RUNS_DIR } from "../repositories/conformanceRepository.mjs";
import { runCell } from "./conformanceCell.mjs";
import { writeConformanceReport } from "./conformanceReport.mjs";
import * as umbra from "../../hooks/adapters/umbra.mjs";
import * as claudecode from "../../hooks/adapters/claudecode.mjs";
import * as pi from "../../hooks/adapters/pi.mjs";

const ADAPTERS = { umbra, claudecode, pi };

/**
 * Tells whether a scenario applies to an agent and this operating system.
 * @param scenario - the scenario
 * @param agent - the agent name
 */
function applies(scenario, agent) {
  if (scenario.platforms && !scenario.platforms.includes(process.platform)) return false;
  return !scenario.agents || scenario.agents.includes(agent);
}

/**
 * Runs one cell, or reads its saved result when the run is resumed and the cell finished.
 * @param runId - the run id
 * @param scenario - the scenario
 * @param agent - the agent name
 */
async function runOrLoad(runId, scenario, agent) {
  const dir = cellFolder(runId, agent, `${scenario.group}__${scenario.id}`);
  const file = path.join(dir, "result.json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const result = { scenario: scenario.id, group: scenario.group, title: scenario.title, agent, ...(await runCell(scenario, ADAPTERS[agent], dir)) };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  return result;
}

/**
 * Runs the conformance scenarios.
 * @param options - { agents, group, scenarioId, runId }
 */
export async function runConformance({ agents, group, scenarioId, runId }) {
  const scenarios = loadScenarios().filter((s) => (!group || s.group === group) && (!scenarioId || s.id === scenarioId));
  const results = [];
  for (const agent of agents) {
    for (const scenario of scenarios.filter((s) => applies(s, agent))) {
      const result = await runOrLoad(runId, scenario, agent);
      console.log(`${agent.padEnd(11)} ${scenario.group}/${scenario.id}: ${result.status}${result.status === "pass" ? "" : ` - ${String(result.detail).slice(0, 160)}`}`);
      results.push(result);
    }
  }
  const versions = Object.fromEntries(agents.map((agent) => [agent, ADAPTERS[agent].version()]));
  const report = writeConformanceReport({ runId, scenarios, results, versions, dir: path.join(CONFORMANCE_RUNS_DIR, runId) });
  console.log(`report: ${report}`);
}
