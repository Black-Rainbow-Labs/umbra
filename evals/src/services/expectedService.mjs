// `node evals/run.mjs expected <run,run,...> [--arm <run id>]` (task-2766). Over a pool of Umbra
// runs, prints each task's pass rate and mean reasoning tokens per cell, and the long thinking
// set: the hard tasks where at least one third of the cells have a reply with 6,000 or more
// reasoning tokens. With --arm it judges an experiment arm against the pool with the four line
// rule of the hill climb 4 plan.

import fs from "node:fs";
import path from "node:path";
import { loadRunCells, runDir } from "../repositories/runRepository.mjs";
import { chatRecords, reasoningOf, reachedOutputLimit, reachedBudget } from "./replyStats.mjs";

const LONG_REPLY = 6000;

/**
 * Loads the finished Umbra cells of several runs.
 * @param runIds - the run ids
 */
function umbraCells(runIds) {
  return runIds.flatMap((runId) => loadRunCells(runId).filter((c) => c.result.agent === "umbra").map((c) => ({ ...c, runId })));
}

/**
 * Returns the total reasoning tokens of a cell.
 * @param cell - { requests }
 */
function cellReasoning(cell) {
  return chatRecords(cell).reduce((s, r) => s + reasoningOf(r), 0);
}

/**
 * Computes per task pass rate, mean reasoning per cell and the share of cells with a long reply.
 * @param cells - the pool's Umbra cells
 */
export function poolStats(cells) {
  const byTask = {};
  for (const cell of cells) {
    const entry = (byTask[cell.result.taskId] ||= { taskId: cell.result.taskId, category: cell.result.category, cells: 0, passed: 0, reasoning: 0, longCells: 0 });
    entry.cells += 1;
    if (cell.result.pass) entry.passed += 1;
    entry.reasoning += cellReasoning(cell);
    if (chatRecords(cell).some((r) => reasoningOf(r) >= LONG_REPLY || reachedOutputLimit(r))) entry.longCells += 1;
  }
  for (const entry of Object.values(byTask)) Object.assign(entry, { passRate: entry.passed / entry.cells, meanReasoning: entry.reasoning / entry.cells, longShare: entry.longCells / entry.cells });
  return byTask;
}

/**
 * Returns the long thinking set: hard tasks where at least one third of the pool's cells have a
 * reply with 6,000 or more reasoning tokens (or one cut at the output limit).
 * @param stats - poolStats output
 */
export function longThinkingSet(stats) {
  return Object.values(stats).filter((s) => s.category === "hard" && s.longShare >= 1 / 3).map((s) => s.taskId).sort();
}

/**
 * Sums expected passes and the spread for a set of cells from the pool's pass rates.
 * @param cells - the arm's cells
 * @param stats - poolStats output
 */
function expectation(cells, stats) {
  const rates = cells.map((c) => stats[c.result.taskId]?.passRate ?? null).filter((p) => p !== null);
  const expected = rates.reduce((s, p) => s + p, 0);
  const spread = Math.sqrt(rates.reduce((s, p) => s + p * (1 - p), 0));
  return { cells: cells.length, passed: cells.filter((c) => c.result.pass).length, expected, spread, holds: cells.filter((c) => c.result.pass).length >= expected - spread };
}

/**
 * Judges an arm with the four line rule: the pass rate holds, the cells where the budget applied
 * hold, no reply reaches the output limit while still thinking, and at least 90% of the replies
 * that reached the budget have a tool call or end the turn with text.
 * @param armCells - the arm's Umbra cells
 * @param stats - poolStats output
 */
export function judgeArm(armCells, stats) {
  const records = armCells.flatMap(chatRecords);
  const budgetCells = armCells.filter((c) => chatRecords(c).some(reachedBudget));
  const reached = records.filter(reachedBudget);
  const acted = reached.filter((r) => r.hasToolCall || r.finishReason === "stop");
  const cutThinking = records.filter((r) => reachedOutputLimit(r) && reasoningOf(r) >= 0.99 * (r.usage?.completion_tokens || 0));
  const all = expectation(armCells, stats);
  const budget = expectation(budgetCells, stats);
  const actedShare = reached.length ? acted.length / reached.length : 1;
  const reasoning = armCells.reduce((s, c) => s + cellReasoning(c), 0) / Math.max(1, armCells.length);
  const poolReasoning = armCells.reduce((s, c) => s + (stats[c.result.taskId]?.meanReasoning || 0), 0) / Math.max(1, armCells.length);
  return {
    all, budget, cutWhileThinking: cutThinking.length, cutAtLimit: records.filter(reachedOutputLimit).length, reached: reached.length, acted: acted.length, actedShare,
    reasoningPerCell: reasoning, poolReasoningPerCell: poolReasoning,
    lines: [all.holds, budget.cells === 0 || budget.holds, cutThinking.length === 0, actedShare >= 0.9],
  };
}

/**
 * Renders the pool table, the long thinking set and, with an arm, its verdict as markdown.
 * @param runIds - the pool's run ids
 * @param stats - poolStats output
 * @param arm - { runId, verdict } or null
 */
function render(runIds, stats, arm) {
  const n0 = (n) => Math.round(n).toLocaleString("en-US");
  const rows = Object.values(stats).sort((a, b) => a.category.localeCompare(b.category) || a.taskId.localeCompare(b.taskId));
  const lines = [`# Expected pass rates: ${runIds.join(", ")}`, "", "| Task | Category | Cells | Passed | Pass rate | Reasoning per cell | Cells with a reply of 6,000 or more |", "|---|---|---|---|---|---|---|"];
  lines.push(...rows.map((s) => `| ${s.taskId} | ${s.category} | ${s.cells} | ${s.passed} | ${(s.passRate * 100).toFixed(1)}% | ${n0(s.meanReasoning)} | ${s.longCells} (${(s.longShare * 100).toFixed(0)}%) |`));
  lines.push("", `Long thinking set (hard tasks, at least one third of cells with a reply of 6,000 or more reasoning tokens): ${longThinkingSet(stats).join(", ")}.`, "");
  if (!arm) return lines.join("\n");
  const v = arm.verdict;
  const line = (ok, text) => `- ${ok ? "holds" : "FAILS"}: ${text}`;
  lines.push(`## Arm ${arm.runId}`, "", `${v.all.cells} cells, reasoning ${n0(v.reasoningPerCell)} per cell against ${n0(v.poolReasoningPerCell)} for the same tasks in the pool.`, "");
  lines.push(line(v.lines[0], `passes ${v.all.passed} against ${v.all.expected.toFixed(1)} expected, spread ${v.all.spread.toFixed(1)} (floor ${(v.all.expected - v.all.spread).toFixed(1)})`));
  lines.push(line(v.lines[1], `cells with a reply that reached the budget: ${v.budget.cells}, passes ${v.budget.passed} against ${v.budget.expected.toFixed(1)} expected, spread ${v.budget.spread.toFixed(1)}`));
  lines.push(line(v.lines[2], `replies at the output limit while still thinking: ${v.cutWhileThinking} (all replies at the limit: ${v.cutAtLimit})`));
  lines.push(line(v.lines[3], `replies that reached the budget: ${v.reached}, with a tool call or a final text: ${v.acted} (${(v.actedShare * 100).toFixed(1)}%)`));
  lines.push("", `Verdict: ${v.lines.every(Boolean) ? "all four lines hold" : "the arm fails the rule"}.`, "");
  return lines.join("\n");
}

/**
 * Builds the expected pass rate report for a pool and optionally an arm, writes expected.md and
 * expected.json (into the arm's folder, or into the folder pool-<ids>), and returns the markdown.
 * @param runIds - the pool's run ids
 * @param armRunId - the arm's run id, or null
 */
export function writeExpected(runIds, armRunId) {
  const stats = poolStats(umbraCells(runIds));
  const arm = armRunId ? { runId: armRunId, verdict: judgeArm(umbraCells([armRunId]), stats) } : null;
  const markdown = render(runIds, stats, arm);
  const folder = armRunId ? runDir(armRunId) : runDir(`pool-${runIds.join("+")}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "expected.json"), JSON.stringify({ runIds, stats, longThinkingSet: longThinkingSet(stats), arm }, null, 2));
  fs.writeFileSync(path.join(folder, "expected.md"), markdown);
  return markdown;
}
