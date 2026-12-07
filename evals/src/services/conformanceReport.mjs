// Builds report.md and report.json of a conformance run. The first part covers the common set, the
// scenarios every agent runs, with counts, a table of every scenario and the scenarios another agent
// passes that Umbra fails. A separate section lists the scenarios only Umbra can run.

import fs from "node:fs";
import path from "node:path";

const STATUS_LABEL = { pass: "pass", fail: "FAIL", cannot_express: "cannot express", error: "ERROR" };
const GROUP_LABEL = { trust: "trust (Umbra approval policy)" };
const POLICY_GROUP = "trust";
const AGENT_LABEL = { umbra: (version) => version, claudecode: (version) => `Claude Code ${version.replace(/\s*\(Claude Code\)/, "")}`, pi: (version) => `pi ${version} with an extension written to the neutral spec` };
const NOTES = [
  "**Umbra approval policy (the trust group).** Umbra asks for approval of a project hook before it runs. Claude Code runs project hooks in print mode and pi trusts a project folder as a whole by design. Those rows are a difference in policy, not a defect, and the table shows the counts with and without them.",
  "**persistent_one_process.** Claude Code runs this scenario through a `type: http` hook. The harness starts one long lived local HTTP server process that implements the hook, and Claude Code posts each event to it, so the check counts one process for the server. pi runs hooks in its own process, so one process is true for pi by construction.",
  "**pi.** The pi column is pi with an extension written to the neutral spec of the scenarios. pi has no hook configuration of its own, so the result says what an extension that follows the spec can do, not what pi does without one.",
  "**Stop hook loop breaker.** In the scenarios `same_feedback_twice` and `cap_ends_the_turn`, the stop hook given to Claude Code returns success when `stop_hook_active` is true, which is Claude Code's guidance for ending a stop hook loop. Umbra and pi get the hook as written.",
  "**Repeated scenarios.** A scenario with `repeat: 5` runs five times on each agent. It counts as passed only when all five runs pass, and the cell shows how many did.",
  "**Informational checks.** A check marked informational is shown in its own section and does not decide whether a scenario passes.",
];

/**
 * Counts results by status for one agent, optionally in one group.
 * @param results - the results to count
 * @param agent - the agent name
 * @param group - the group, or null for all
 */
export function countFor(results, agent, group) {
  const mine = results.filter((r) => r.agent === agent && (!group || r.group === group));
  const count = (status) => mine.filter((r) => r.status === status).length;
  return { total: mine.length, passed: count("pass"), failed: count("fail") + count("error"), cannotExpress: count("cannot_express") };
}

/**
 * Names a column of the report for an agent: the agent name and version, or the longer label.
 * @param agent - the agent name
 * @param versions - the agent versions
 */
function columnLabel(agent, versions) {
  return AGENT_LABEL[agent] ? AGENT_LABEL[agent](versions[agent]) : `${agent} ${versions[agent]}`;
}

/**
 * Formats the counts of one agent: passed / failed / cannot express, or n/a when it has no results.
 * @param counts - what countFor returned
 */
function countText(counts) {
  return counts.total ? `${counts.passed} / ${counts.failed} / ${counts.cannotExpress}` : "n/a";
}

/**
 * Builds the table of counts for each group and agent over the common set.
 * @param results - the common set results
 * @param agents - the agent names
 * @param versions - the agent versions
 */
function groupTable(results, agents, versions) {
  const groups = [...new Set(results.map((r) => r.group))];
  const cell = (agent, group) => countText(countFor(results, agent, group));
  const rows = groups.map((group) => `| ${GROUP_LABEL[group] || group} | ${agents.map((agent) => cell(agent, group)).join(" | ")} |`);
  const total = `| **all common scenarios** | ${agents.map((agent) => cell(agent, null)).join(" | ")} |`;
  const without = results.filter((r) => r.group !== POLICY_GROUP);
  const outside = `| **all except the Umbra approval policy group** | ${agents.map((agent) => countText(countFor(without, agent, null))).join(" | ")} |`;
  return [`| Group | ${agents.map((a) => columnLabel(a, versions)).join(" | ")} |`, `|---|${agents.map(() => "---|").join("")}`, ...rows, total, outside].join("\n");
}

/**
 * Formats one result for a table cell: the status, the number of passed runs for a repeated
 * scenario, and the reason when it did not pass.
 * @param r - the result
 */
function resultText(r) {
  const runs = r.runs ? ` ${r.passes}/${r.runs}` : "";
  const reason = r.status === "pass" ? "" : `: ${String(r.detail).replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 220)}`;
  return `${STATUS_LABEL[r.status]}${runs}${reason}`;
}

/**
 * Builds the table with one row for each scenario and each agent's result.
 * @param results - the results to show
 * @param agents - the agent names
 * @param versions - the agent versions
 * @param missing - the text for an agent with no result for a scenario
 */
function scenarioTable(results, agents, versions, missing) {
  const ids = [...new Map(results.map((r) => [`${r.group}/${r.scenario}`, r])).keys()].sort();
  const rows = ids.map((id) => {
    const cells = agents.map((agent) => {
      const r = results.find((x) => x.agent === agent && `${x.group}/${x.scenario}` === id);
      return r ? resultText(r) : missing;
    });
    return `| ${id} | ${cells.join(" | ")} |`;
  });
  return [`| Scenario | ${agents.map((a) => columnLabel(a, versions)).join(" | ")} |`, `|---|${agents.map(() => "---|").join("")}`, ...rows].join("\n");
}

/**
 * Lists every cell where Umbra fails, and the other agents that pass it.
 * @param results - every result
 * @param agents - the agent names
 */
function umbraBehind(results, agents) {
  if (!agents.includes("umbra")) return "Umbra was not run.";
  const out = [];
  for (const r of results.filter((x) => x.agent === "umbra" && (x.status === "fail" || x.status === "error"))) {
    const others = results.filter((x) => x.agent !== "umbra" && x.scenario === r.scenario && x.group === r.group && x.status === "pass").map((x) => x.agent);
    out.push(`- ${r.group}/${r.scenario}: Umbra ${r.status === "error" ? "ERROR" : "FAIL"}, ${others.length ? `passed by ${others.join(", ")}` : "no other agent passes it"}. ${String(r.detail).replace(/\n/g, " ").slice(0, 220)}`);
  }
  return out.length ? out.join("\n") : "None.";
}

/**
 * Lists the informational checks of every result that has any.
 * @param results - every result
 */
function infoSection(results) {
  const rows = results.filter((r) => r.info && r.info.length).flatMap((r) => r.info.map((i) => `- ${r.agent} ${r.group}/${r.scenario}: ${i.pass ? "yes" : "no"}. ${String(i.detail).replace(/\n/g, " ").slice(0, 200)}`));
  return rows.length ? rows.join("\n") : "None.";
}

/**
 * Splits the results into the common set (scenarios with no agent restriction) and the scenarios
 * restricted to some agents.
 * @param scenarios - the loaded scenarios
 * @param results - every result
 */
function splitResults(scenarios, results) {
  const restricted = new Set(scenarios.filter((s) => s.agents).map((s) => `${s.group}/${s.id}`));
  const key = (r) => `${r.group}/${r.scenario}`;
  return { common: results.filter((r) => !restricted.has(key(r))), restricted: results.filter((r) => restricted.has(key(r))) };
}

/**
 * Builds the markdown of the report.
 * @param options - { runId, scenarios, results, versions }
 */
function buildMarkdown({ runId, scenarios, results, versions }) {
  const agents = Object.keys(versions);
  const { common, restricted } = splitResults(scenarios, results);
  const commonCount = new Set(common.map((r) => `${r.group}/${r.scenario}`)).size;
  return [
    `# Hooks conformance report: ${runId}`, "",
    `Scenarios loaded: ${scenarios.length}. The common set, which every agent runs, has ${commonCount}. Agent versions: ${agents.map((a) => `${a} ${versions[a]}`).join(", ")}.`, "",
    "Each cell of the first table is passed / failed / cannot express. A scenario an agent cannot express counts as not passed.", "",
    "## Common set totals", "", groupTable(common, agents, versions), "",
    "## Common set scenarios", "", scenarioTable(common, agents, versions, "n/a"), "",
    "## Scenarios only Umbra can run", "", "The other agents have no mode to drive these, so they are not run.", "", restricted.length ? scenarioTable(restricted, agents, versions, "not run") : "None.", "",
    "## Cells where Umbra fails, and scenarios another agent passes that Umbra fails", "", umbraBehind(results, agents), "",
    "## Informational checks", "", infoSection(results), "",
    "## Notes", "", NOTES.map((n) => `- ${n}`).join("\n"), "",
  ].join("\n");
}

/**
 * Writes report.md and report.json into the run folder and returns the markdown path.
 * @param options - { runId, scenarios, results, versions, dir }
 */
export function writeConformanceReport({ runId, scenarios, results, versions, dir }) {
  const agents = Object.keys(versions);
  const { common } = splitResults(scenarios, results);
  const summary = Object.fromEntries(agents.map((agent) => [agent, countFor(common, agent, null)]));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "report.md"), buildMarkdown({ runId, scenarios, results, versions }));
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ runId, versions, summaryCommonSet: summary, results }, null, 2));
  return path.join(dir, "report.md");
}
