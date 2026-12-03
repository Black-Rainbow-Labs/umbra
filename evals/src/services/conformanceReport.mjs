// Builds report.md and report.json of a conformance run: counts for each agent and group, the table
// of every scenario, and the scenarios another agent passes that Umbra fails.

import fs from "node:fs";
import path from "node:path";

const STATUS_LABEL = { pass: "pass", fail: "FAIL", cannot_express: "cannot express", error: "ERROR" };

/**
 * Counts results by status for one agent, optionally in one group.
 * @param results - every result
 * @param agent - the agent name
 * @param group - the group, or null for all
 */
export function countFor(results, agent, group) {
  const mine = results.filter((r) => r.agent === agent && (!group || r.group === group));
  const count = (status) => mine.filter((r) => r.status === status).length;
  return { total: mine.length, passed: count("pass"), failed: count("fail") + count("error"), cannotExpress: count("cannot_express") };
}

/**
 * Builds the table of counts for each group and agent.
 * @param results - every result
 * @param agents - the agent names
 */
function groupTable(results, agents) {
  const groups = [...new Set(results.map((r) => r.group))];
  const cell = (agent, group) => { const c = countFor(results, agent, group); return c.total ? `${c.passed} / ${c.failed} / ${c.cannotExpress}` : "n/a"; };
  const rows = groups.map((group) => `| ${group} | ${agents.map((agent) => cell(agent, group)).join(" | ")} |`);
  const total = `| **all** | ${agents.map((agent) => cell(agent, null)).join(" | ")} |`;
  return [`| Group | ${agents.join(" | ")} |`, `|---|${agents.map(() => "---|").join("")}`, ...rows, total].join("\n");
}

/**
 * Builds the table with one row for each scenario and each agent's result.
 * @param results - every result
 * @param agents - the agent names
 */
function scenarioTable(results, agents) {
  const ids = [...new Map(results.map((r) => [`${r.group}/${r.scenario}`, r])).keys()].sort();
  const rows = ids.map((id) => {
    const cells = agents.map((agent) => {
      const r = results.find((x) => x.agent === agent && `${x.group}/${x.scenario}` === id);
      return r ? `${STATUS_LABEL[r.status]}${r.status === "pass" ? "" : `: ${String(r.detail).replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 220)}`}` : "n/a";
    });
    return `| ${id} | ${cells.join(" | ")} |`;
  });
  return [`| Scenario | ${agents.join(" | ")} |`, `|---|${agents.map(() => "---|").join("")}`, ...rows].join("\n");
}

/**
 * Lists the scenarios another agent passes and Umbra fails.
 * @param results - every result
 * @param agents - the agent names
 */
function umbraBehind(results, agents) {
  if (!agents.includes("umbra")) return "Umbra was not run.";
  const out = [];
  for (const r of results.filter((x) => x.agent === "umbra" && (x.status === "fail" || x.status === "error"))) {
    const others = results.filter((x) => x.agent !== "umbra" && x.scenario === r.scenario && x.group === r.group && x.status === "pass").map((x) => x.agent);
    if (others.length) out.push(`- ${r.group}/${r.scenario}: passed by ${others.join(", ")}`);
  }
  return out.length ? out.join("\n") : "None.";
}

/**
 * Writes report.md and report.json into the run folder and returns the markdown path.
 * @param options - { runId, scenarios, results, versions, dir }
 */
export function writeConformanceReport({ runId, scenarios, results, versions, dir }) {
  const agents = Object.keys(versions);
  const summary = Object.fromEntries(agents.map((agent) => [agent, countFor(results, agent, null)]));
  const md = [
    `# Hooks conformance report: ${runId}`, "",
    `Scenarios loaded: ${scenarios.length}. Agent versions: ${agents.map((a) => `${a} ${versions[a]}`).join(", ")}.`, "",
    "Each cell is passed / failed / cannot express. A scenario an agent cannot express counts as not passed.", "",
    groupTable(results, agents), "",
    "## Scenarios", "", scenarioTable(results, agents), "",
    "## Scenarios another agent passes and Umbra fails", "", umbraBehind(results, agents), "",
  ].join("\n");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "report.md"), md);
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ runId, versions, summary, results }, null, 2));
  return path.join(dir, "report.md");
}
