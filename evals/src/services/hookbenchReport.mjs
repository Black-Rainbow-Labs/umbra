// The statistics and the report of the hookbench command: medians per agent and arm, and the added
// time per hook run against the same agent's run with no hooks.

import fs from "node:fs";
import path from "node:path";

export const TOOL_CALLS = 50;
export const HOOK_RUNS_PER_CALL = { none: 0, "oneshot-native": 2, "oneshot-node": 2, persistent: 2, five: 10, nomatch: 0 };

/**
 * Returns the median of a list of numbers, or null for an empty list.
 * @param values - the numbers
 */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Summarizes the cell results of one agent and arm.
 * @param results - the result lines of that agent and arm
 */
function summarizeCells(results) {
  const passed = results.filter((r) => r.status === "pass");
  const failed = results.filter((r) => r.status === "fail" || r.status === "error");
  if (!results.length || results.every((r) => r.status === "cannot_express")) return { state: "cannot express", detail: results[0]?.detail || "" };
  const wall = median(passed.map((r) => r.wallMs));
  return { state: passed.length ? "ok" : "failed", passed: passed.length, failed: failed.length, wallMs: wall, perCallMs: wall === null ? null : wall / TOOL_CALLS, hookStarts: median(passed.map((r) => r.hookStarts)), failures: failed.map((r) => r.detail) };
}

/**
 * Adds the added time per hook run (or per call when the arm has no matching hook runs) to a summary.
 * @param summary - the summary of one arm
 * @param base - the summary of the same agent's `none` arm
 * @param arm - the arm name
 */
function withAddedTime(summary, base, arm) {
  if (summary.state !== "ok" || arm === "none" || !base || base.state !== "ok") return summary;
  const added = summary.perCallMs - base.perCallMs;
  const runs = HOOK_RUNS_PER_CALL[arm];
  return runs ? { ...summary, addedPerHookRunMs: added / runs } : { ...summary, addedPerCallMs: added };
}

/**
 * Builds { agent: { arm: summary } } from every result line.
 * @param results - every result line
 * @param agents - the agents, in order
 * @param arms - the arms, in order
 */
export function summarize(results, agents, arms) {
  const out = {};
  for (const agent of agents) {
    out[agent] = {};
    const base = summarizeCells(results.filter((r) => r.agent === agent && r.arm === "none"));
    for (const arm of arms) out[agent][arm] = withAddedTime(summarizeCells(results.filter((r) => r.agent === agent && r.arm === arm)), base, arm);
  }
  return out;
}

/**
 * Formats a number of milliseconds, or a dash when it is missing.
 * @param ms - milliseconds or null
 * @param digits - decimals to keep
 */
function fmt(ms, digits = 1) {
  return ms === null || ms === undefined ? "-" : ms.toFixed(digits);
}

/**
 * Builds one table row of the report.
 * @param arm - the arm name
 * @param s - the summary of the arm
 */
function rowOf(arm, s) {
  if (s.state === "cannot express") return `| ${arm} | cannot express | | | | | ${s.detail} |`;
  if (s.state === "failed") return `| ${arm} | failed | | | | | ${s.failures.slice(0, 1).join("").slice(0, 140)} |`;
  const added = s.addedPerHookRunMs !== undefined ? `${fmt(s.addedPerHookRunMs, 2)} per hook run` : s.addedPerCallMs !== undefined ? `${fmt(s.addedPerCallMs, 2)} per call` : "-";
  const left = s.failed ? `${s.failed} cell(s) failed and are left out` : "";
  return `| ${arm} | ${s.passed} | ${fmt(s.wallMs, 0)} | ${fmt(s.perCallMs, 1)} | ${added} | ${fmt(s.hookStarts, 0)} | ${left} |`;
}

/**
 * Writes the Markdown report: one table per agent.
 * @param summary - { agent: { arm: summary } }
 * @param meta - { runId, reps, versions }
 */
function markdownOf(summary, meta) {
  const lines = [`# Hook overhead benchmark: ${meta.runId}`, "", `Repetitions: ${meta.reps}. Each session is ${TOOL_CALLS} bash calls of \`true\` and a final reply. Times are medians in milliseconds. Added time is against the same agent's \`none\` arm.`, ""];
  for (const [agent, arms] of Object.entries(summary)) {
    lines.push(`## ${agent}`, "", `Version: ${meta.versions[agent] || "unknown"}`, "", "| arm | cells passed | session ms | per call ms | added ms | hook process starts | note |", "|---|---|---|---|---|---|---|");
    for (const [arm, s] of Object.entries(arms)) lines.push(rowOf(arm, s));
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Writes report.md and report.json into the run folder and returns the Markdown path.
 * @param dir - the run folder
 * @param summary - { agent: { arm: summary } }
 * @param meta - { runId, reps, versions }
 */
export function writeHookbenchReport(dir, summary, meta) {
  fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify({ ...meta, summary }, null, 2));
  const file = path.join(dir, "report.md");
  fs.writeFileSync(file, markdownOf(summary, meta));
  return file;
}
