// Compares two arms of the plan mode experiment (task-3158): the cells of one agent in one or more
// runs against the cells of an agent in other runs, task by task. Prints the effect of the arm
// on pass rate, mean score, requests, tokens, wall time and files changed before the reply, with a
// paired bootstrap 95% interval over tasks, overall and per task group.

import path from "node:path";
import { loadRunCells, runDir } from "../repositories/runRepository.mjs";
import { loadAllTasks } from "../repositories/taskRepository.mjs";
import { pairedBootstrap } from "./scorecardVerdict.mjs";
import { mean } from "../utils/stats.mjs";
import { writeJson } from "../utils/files.mjs";
import fs from "node:fs";

/**
 * Parses an arm given on the command line: run ids joined by `+`, then optionally `:agent`.
 * `p0-a+p0-b:umbra` is the Umbra cells of two runs, with the reps of the second numbered after
 * the first.
 * @param spec - the arm text
 * @param defaultAgent - the agent when the text names none
 */
export function parseArm(spec, defaultAgent = "umbra") {
  const [runs, agent] = spec.split(":");
  return { label: spec, runIds: runs.split("+").filter(Boolean), agent: agent || defaultAgent };
}

/**
 * Loads the finished cells of an arm, optionally only the given tasks.
 * @param arm - { runIds, agent }
 * @param taskIds - task ids to keep, or null for all
 */
function armCells(arm, taskIds) {
  return arm.runIds.flatMap((runId) => loadRunCells(runId)).filter((c) => c.result.agent === arm.agent && (!taskIds || taskIds.includes(c.result.taskId)));
}

/**
 * Returns the per cell values the comparison reads from one cell.
 * @param cell - { result, requests }
 */
function cellValues(cell) {
  const chats = cell.requests.filter((r) => r.kind === "chat" || r.kind === undefined);
  const usage = (key) => chats.reduce((total, r) => total + (r.usage?.[key] || 0), 0);
  const r = cell.result;
  return { pass: r.pass ? 1 : 0, score: r.score, requests: chats.length, promptTokens: usage("prompt_tokens"), completionTokens: usage("completion_tokens"), wallSeconds: r.wallMs / 1000, filesChangedBeforeReply: r.filesChangedBeforeReply ?? null, planGuardRefusals: r.planGuardRefusals || 0, stepLimitHit: r.stepLimitHit ? 1 : 0 };
}

/**
 * Groups cell values by task id.
 * @param cells - the cells of one arm
 */
function byTask(cells) {
  const out = {};
  for (const cell of cells) (out[cell.result.taskId] ||= []).push(cellValues(cell));
  return out;
}

/**
 * Sums up one side over a set of tasks: means per cell, requests per passed cell, and the share of
 * cells that changed no file before the reply.
 * @param tasks - { taskId: values[] } for one side
 * @param ids - the task ids to include
 */
function sideSummary(tasks, ids) {
  const cells = ids.flatMap((id) => tasks[id] || []);
  const avg = (key) => mean(cells.map((v) => v[key]));
  const withReply = cells.filter((v) => v.filesChangedBeforeReply !== null);
  const passed = cells.filter((v) => v.pass).length;
  return { cells: cells.length, passRate: avg("pass"), meanScore: avg("score"), requests: avg("requests"), requestsPerPass: passed ? cells.reduce((t, v) => t + v.requests, 0) / passed : null, promptTokens: avg("promptTokens"), completionTokens: avg("completionTokens"), wallSeconds: avg("wallSeconds"), filesChangedBeforeReply: withReply.length ? mean(withReply.map((v) => v.filesChangedBeforeReply)) : null, noChangeBeforeReply: withReply.length ? withReply.filter((v) => v.filesChangedBeforeReply === 0).length / withReply.length : null, planGuardRefusals: avg("planGuardRefusals"), stepLimitHits: avg("stepLimitHit") };
}

/**
 * Paired bootstrap of arm minus base over the tasks both sides ran, for one per cell value.
 * @param base - { taskId: values[] }
 * @param arm - { taskId: values[] }
 * @param ids - the shared task ids
 * @param key - the value name
 */
function pairedDiff(base, arm, ids, key) {
  const diffs = ids.map((id) => mean(arm[id].map((v) => v[key])) - mean(base[id].map((v) => v[key])));
  return pairedBootstrap(diffs);
}

/**
 * Builds the comparison for a group of tasks.
 * @param base - base side by task
 * @param arm - arm side by task
 * @param ids - task ids in the group that both sides ran
 */
function groupComparison(base, arm, ids) {
  return { tasks: ids.length, base: sideSummary(base, ids), arm: sideSummary(arm, ids), passRate: pairedDiff(base, arm, ids, "pass"), meanScore: pairedDiff(base, arm, ids, "score"), requests: pairedDiff(base, arm, ids, "requests") };
}

/**
 * Returns the group of each task: its `group` field in task.json, otherwise its category.
 */
function taskGroups() {
  return Object.fromEntries(loadAllTasks().map((t) => [t.id, t.group ? `${t.category}/${t.group}` : t.category]));
}

/**
 * Compares an arm with a base and writes armdiff.md and armdiff.json into the first run of the arm.
 * @param baseSpec - the base arm text, for example `p0-a:umbra`
 * @param armSpec - the arm text, for example `p2-a:umbra`
 * @param taskIds - tasks to keep, or null
 */
export function writeArmDiff(baseSpec, armSpec, taskIds = null) {
  const baseArm = parseArm(baseSpec);
  const arm = parseArm(armSpec);
  const base = byTask(armCells(baseArm, taskIds));
  const other = byTask(armCells(arm, taskIds));
  const shared = Object.keys(base).filter((id) => other[id]).sort();
  const groups = taskGroups();
  const names = [...new Set(shared.map((id) => groups[id] || "other"))].sort();
  const result = { base: baseArm.label, arm: arm.label, overall: groupComparison(base, other, shared), groups: Object.fromEntries(names.map((g) => [g, groupComparison(base, other, shared.filter((id) => (groups[id] || "other") === g))])), perTask: Object.fromEntries(shared.map((id) => [id, { base: sideSummary(base, [id]).passRate, arm: sideSummary(other, [id]).passRate, baseCells: base[id].length, armCells: other[id].length }])) };
  const dir = runDir(arm.runIds[0]);
  fs.mkdirSync(dir, { recursive: true });
  const stem = `armdiff-${baseArm.label.replace(/[^\w.+-]/g, "_")}`;
  writeJson(path.join(dir, `${stem}.json`), result);
  const markdown = armDiffMarkdown(result);
  fs.writeFileSync(path.join(dir, `${stem}.md`), markdown);
  return markdown;
}

/**
 * Formats a number for the table: a rate as a percentage, other values with one decimal.
 * @param value - the number or null
 * @param rate - true for a rate
 */
function fmt(value, rate = false) {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  return rate ? `${(value * 100).toFixed(1)}%` : value >= 1000 ? Math.round(value).toLocaleString("en-US") : value.toFixed(1);
}

/**
 * Formats a bootstrap interval as "observed [low, high]".
 * @param interval - the pairedBootstrap result or null
 * @param rate - true for a rate, printed in points
 */
function fmtInterval(interval, rate = false) {
  if (!interval) return "-";
  const f = (v) => (rate ? (v * 100).toFixed(1) : v.toFixed(1));
  return `${f(interval.observed)} [${f(interval.low)}, ${f(interval.high)}]`;
}

/**
 * Builds the markdown of an arm comparison.
 * @param result - what writeArmDiff computed
 */
function armDiffMarkdown(result) {
  const lines = [`# ${result.arm} against ${result.base}`, "", "Arm minus base. Intervals are a paired bootstrap over tasks, 95%, 10,000 resamples, seed 2712. Rates are in points.", ""];
  lines.push("| Group | Tasks | Cells base / arm | Pass rate base | Pass rate arm | Difference | Mean score difference | Requests base / arm | Requests per pass base / arm | Prompt tokens base / arm | Wall s base / arm | Files changed before reply base / arm | Cells with no change before reply base / arm | Guard refusals arm |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  const row = (name, g) => `| ${name} | ${g.tasks} | ${g.base.cells} / ${g.arm.cells} | ${fmt(g.base.passRate, true)} | ${fmt(g.arm.passRate, true)} | ${fmtInterval(g.passRate, true)} | ${fmtInterval(g.meanScore, true)} | ${fmt(g.base.requests)} / ${fmt(g.arm.requests)} | ${fmt(g.base.requestsPerPass)} / ${fmt(g.arm.requestsPerPass)} | ${fmt(g.base.promptTokens)} / ${fmt(g.arm.promptTokens)} | ${fmt(g.base.wallSeconds)} / ${fmt(g.arm.wallSeconds)} | ${fmt(g.base.filesChangedBeforeReply)} / ${fmt(g.arm.filesChangedBeforeReply)} | ${fmt(g.base.noChangeBeforeReply, true)} / ${fmt(g.arm.noChangeBeforeReply, true)} | ${fmt(g.arm.planGuardRefusals)} |`;
  lines.push(row("all", result.overall));
  for (const [name, g] of Object.entries(result.groups)) lines.push(row(name, g));
  lines.push("", "| Task | Pass rate base | Pass rate arm | Cells base / arm |", "|---|---|---|---|");
  for (const [id, t] of Object.entries(result.perTask)) lines.push(`| ${id} | ${fmt(t.base, true)} | ${fmt(t.arm, true)} | ${t.baseCells} / ${t.armCells} |`);
  return lines.join("\n") + "\n";
}
