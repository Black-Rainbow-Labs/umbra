// Builds scorecard.json and scorecard.md for a run, with a head to head table of Umbra and pi.

import fs from "node:fs";
import path from "node:path";
import { runDir, loadRunCells } from "../repositories/runRepository.mjs";
import { readJson, writeJson } from "../utils/files.mjs";
import { agentScorecard } from "./scorecardMetrics.mjs";
import { signTest, mean } from "../utils/stats.mjs";
import { scorecardCells } from "./scorecardCells.mjs";
import { renderMarkdown } from "./scorecardMarkdown.mjs";
import { verdictOf, BEHIND_VERDICTS, perTaskDifferences, pairedBootstrap } from "./scorecardVerdict.mjs";
import { anthropicSections } from "./anthropicReport.mjs";

// The names the report prints for an agent compared with Umbra in place of pi (task-3017).
const AGENT_LABELS = { claudecode: "Claude Code" };

// Each head to head metric: where it lives, its label, whether higher is better, and, for a row
// that is only reported, `true` in the fourth place: a reported row never goes on the list.
export const HEAD_TO_HEAD = [
  ["overall.passRate", "Pass rate", true], ["overall.meanScore", "Mean score", true],
  ["overall.promptTokens", "Prompt tokens, total", false], ["overall.uncachedPromptTokens", "Uncached prompt tokens, total", false],
  ["overall.completionTokens", "Completion tokens, total", false], ["overall.reasoningTokens", "Reasoning tokens, total", false],
  ["overall.reasoningTokensPerPass", "Reasoning tokens per passed task", false],
  ["overall.requests", "Requests, total", false], ["overall.promptTokensPerPass", "Prompt tokens per passed task", false],
  ["overall.uncachedPromptTokensPerPass", "Uncached prompt tokens per passed task", false], ["overall.completionTokensPerPass", "Completion tokens per passed task", false],
  ["overall.requestsPerPass", "Requests per passed task", false], ["overall.firstRequestPromptTokens", "First request prompt tokens (fixed overhead)", false],
  ["overall.cacheHitRate", "Cache hit rate", true], ["overall.wallSecondsPerTask", "Wall seconds per task", false],
  ["overall.meanTimeToFirstContentMs", "Mean time to first content, ms", false], ["overall.totalModelSeconds", "Total model seconds", false],
  ["overall.meanTimeToFirstNonEmptyContentMs", "Mean time to first delta with text, thinking, a signature or tool input, ms (reported)", false, true],
  ["overall.runsWithNoToolCall", "Runs with no tool call", false], ["overall.runsHitLimit", "Runs that hit the step or time limit", false],
  ["overall.httpErrorRequests", "Requests with HTTP errors", false], ["overall.malformedToolCalls", "Malformed or unknown tool calls", false],
  ["overall.nonzeroExits", "Runs with a nonzero exit", false], ["compaction.compactionPassRate", "Compaction pass rate", true],
  ["compaction.compactionMeanScore", "Compaction mean score", true], ["compaction.windowExceededRequests", "Requests over the context window", false],
  ["compaction.cacheHitRateAfterCompaction", "Cache hit rate, 5 requests after a compaction", true], ["compaction.peakPromptTokensWithWindow", "Peak prompt tokens on window tasks", false],
  ["overall.isolationBreaches", "Runs that reached evals/tasks", false], ["overall.outsidePathRuns", "Runs that named a path outside the workspace (reported)", false, true],
  ["overall.thinkingOffRequests", "Requests the agent sent with thinking off (reported)", false, true],
  ["overall.outputLimitReplies", "Replies that reached the output limit (reported)", false, true],
  ["overall.misplacedOutputRuns", "Cells whose last written file is outside the workspace root (reported)", false, true],
  ["hard.passRate", "Hard tier pass rate", true], ["hard.meanScore", "Hard tier mean score", true],
  ["overall.cellsWithChildRate", "Cells with a sub agent (reported)", false, true], ["overall.childrenPerCell", "Sub agents per cell (reported)", false, true],
  ["overall.childRequestShare", "Share of requests made by sub agents (reported)", false, true], ["overall.childPromptTokenShare", "Share of prompt tokens sent by sub agents (reported)", false, true],
  ["overall.parentPeakPromptTokens", "Largest prompt of the main conversation, mean per cell (reported)", false, true],
  ["overall.cacheHitRateAfterChild", "Cache hit rate of the main conversation's first request after a sub agent (reported)", true, true],
];

/**
 * Reads a dotted path such as "overall.passRate" from an object.
 * @param object - the scorecard of one agent
 * @param dotted - the path
 */
function pick(object, dotted) {
  return dotted.split(".").reduce((value, key) => (value == null ? undefined : value[key]), object);
}

/**
 * Returns a metric's value for each rep of one agent, leaving out reps where it is undefined.
 * @param repCards - the agent's scorecard for each rep
 * @param key - the metric path
 */
function perRepValues(repCards, key) {
  return (repCards || []).map((card) => pick(card, key)).filter(Number.isFinite);
}

/**
 * Builds one head to head row. Each agent's value is the mean of its per rep values, so a run of
 * 1 rep and a run of 3 reps are on the same scale. The noise band is the spread (largest minus
 * smallest) of pi's per rep values. The verdict is one of the five from `verdictOf`, and a row whose
 * verdict is `pi` or `tie, pi ahead` is marked `behind`.
 * @param repCards - { umbra: scorecard per rep, pi: scorecard per rep }
 * @param metric - [path, label, higherIsBetter]
 */
function headToHeadRow(repCards, metric) {
  const [key, label, higherIsBetter, reported = false] = metric;
  const piValues = perRepValues(repCards.pi, key);
  const umbra = mean(perRepValues(repCards.umbra, key));
  const pi = mean(piValues);
  const noise = piValues.length > 1 ? Math.max(...piValues) - Math.min(...piValues) : null;
  const better = verdictOf({ key, umbra, pi, noise, higherIsBetter });
  const relative = Number.isFinite(umbra) && Number.isFinite(pi) && pi !== 0 ? (umbra - pi) / Math.abs(pi) : null;
  return { key, label, higherIsBetter, umbra: umbra ?? null, pi: pi ?? null, noise, better, relative, reported, behind: !reported && BEHIND_VERDICTS.has(better) };
}

/**
 * Adds one pass rate row per task category, so a category where pi passes more shows on the
 * list even when it is not one of the categories with rows of their own (task-2712).
 * @param cards - { umbra, pi } scorecards over all reps
 * @param repCards - { umbra, pi } scorecards per rep
 */
function categoryRows(cards, repCards) {
  const names = Object.keys(cards.umbra?.perCategory || {}).filter((name) => cards.pi?.perCategory?.[name]).sort();
  return names.map((name) => headToHeadRow(repCards, [`perCategory.${name}.passRate`, `Category pass rate: ${name}`, true]));
}

/**
 * Adds one pass rate row per task group, such as the groups A to F of the hooks tier, judged with
 * the same verdict function as every other row.
 * @param cards - { umbra, pi } scorecards over all reps
 * @param repCards - { umbra, pi } scorecards per rep
 */
function groupRows(cards, repCards) {
  const names = Object.keys(cards.umbra?.perGroup || {}).filter((name) => cards.pi?.perGroup?.[name]).sort();
  return names.map((name) => headToHeadRow(repCards, [`perGroup.${name}.passRate`, `Group pass rate: ${name}`, true]));
}

/**
 * Paired bootstrap intervals over tasks for pass rate, mean score and reasoning tokens per rep.
 * Reported beside the band; they do not decide a verdict.
 * @param cells - every cell of the scorecard
 */
function bootstrapIntervals(cells) {
  const reasoning = (cell) => cell.requests.filter((r) => r.kind === "chat").reduce((total, r) => total + (r.usage?.reasoning_tokens || 0), 0);
  const tasks = (valueOf) => perTaskDifferences(cells, valueOf);
  const passCount = tasks((c) => (c.result.pass ? 1 : 0)).length;
  return {
    passRate: pairedBootstrap(tasks((c) => (c.result.pass ? 1 : 0))),
    meanScore: pairedBootstrap(tasks((c) => c.result.score)),
    reasoningTokens: passCount ? pairedBootstrap(tasks(reasoning), { total: true }) : null,
  };
}

/**
 * Adds one row per session scenario, and one per session cost measurement, to the head to head
 * table.
 * @param cards - { umbra, pi } scorecards over all reps
 * @param repCards - { umbra, pi } scorecards per rep
 */
function sessionRows(cards, repCards) {
  const names = [...new Set([...Object.keys(cards.umbra?.sessions || {}), ...Object.keys(cards.pi?.sessions || {})])].sort();
  const rows = names.map((name) => headToHeadRow(repCards, [`sessions.${name}.passRate`, `Session pass rate: ${name}`, true]));
  const costs = [["sessionCost.resumeStartupMs", "Resume startup ms, long session", false], ["sessionCost.storeBytesPerStep", "Session store bytes written per step", false]];
  const measured = costs.filter(([key]) => Number.isFinite(pick(cards.umbra, key)) || Number.isFinite(pick(cards.pi, key)));
  return rows.concat(measured.map((metric) => headToHeadRow(repCards, metric)));
}

/**
 * Judges a category row again with more pi reps (task-2766). A category where pi passed every
 * cell of its reference reps has a band of 0, so one failed Umbra cell lists it. Such a row is
 * judged against the reference reps plus the pi reps of `zeroBandRunId`, numbered after them, when
 * that run holds every task of the category. Other rows are returned unchanged.
 * @param row - a head to head row
 * @param cells - every cell of the scorecard
 * @param repCards - { umbra, pi } scorecards per rep
 * @param extraPi - the pi cells of the extra run, renumbered
 */
function withExtraPiReps(row, cells, repCards, extraPi) {
  const category = row.key.match(/^perCategory\.(.+)\.passRate$/)?.[1];
  if (!category || row.noise !== 0 || row.pi !== 1 || !extraPi.length) return row;
  const tasks = new Set(cells.filter((c) => c.result.agent === "pi" && c.result.category === category).map((c) => c.result.taskId));
  const extraTasks = new Set(extraPi.filter((c) => c.result.category === category).map((c) => c.result.taskId));
  if (!tasks.size || [...tasks].some((t) => !extraTasks.has(t))) return row;
  const piCells = [...cells.filter((c) => c.result.agent === "pi" && tasks.has(c.result.taskId)), ...extraPi.filter((c) => tasks.has(c.result.taskId))];
  const reps = [...new Set(piCells.map((c) => c.result.rep))].sort((a, b) => a - b);
  const pi = reps.map((rep) => agentScorecard(piCells.filter((c) => c.result.rep === rep)));
  const judged = headToHeadRow({ umbra: repCards.umbra, pi }, [row.key, `${row.label} (judged against ${reps.length} pi reps)`, true]);
  return { ...judged, piReps: reps.length };
}

/**
 * Loads the pi cells of an extra run, with their reps numbered after the reference's.
 * @param runId - the extra run id, or null
 * @param cells - the scorecard's cells, for the reference's highest rep
 */
export function extraPiCells(runId, cells) {
  if (!runId) return [];
  const offset = Math.max(0, ...cells.filter((c) => c.result.agent === "pi").map((c) => c.result.rep));
  return loadRunCells(runId).filter((c) => c.result.agent === "pi").map((c) => ({ ...c, result: { ...c.result, rep: c.result.rep + offset } }));
}

/**
 * Builds each agent's scorecard once per rep.
 * @param cells - every cell
 * @param agents - the agent names
 */
function scorecardsPerRep(cells, agents) {
  return Object.fromEntries(agents.map((agent) => {
    const own = cells.filter((c) => c.result.agent === agent);
    const reps = [...new Set(own.map((c) => c.result.rep))].sort((a, b) => a - b);
    return [agent, reps.map((rep) => agentScorecard(own.filter((c) => c.result.rep === rep)))];
  }));
}

/**
 * Paired sign test over tasks: per task, compares the two agents' pass rates across reps.
 * @param cells - every cell of the run
 */
function pairedSignTest(cells) {
  const byTask = {};
  for (const cell of cells) {
    const entry = (byTask[cell.result.taskId] ||= { umbra: [], pi: [] });
    entry[cell.result.agent]?.push(cell.result.pass ? 1 : 0);
  }
  let wins = 0, losses = 0, ties = 0;
  for (const entry of Object.values(byTask)) {
    if (!entry.umbra.length || !entry.pi.length) continue;
    const difference = entry.umbra.reduce((a, b) => a + b, 0) / entry.umbra.length - entry.pi.reduce((a, b) => a + b, 0) / entry.pi.length;
    if (difference > 0) wins += 1; else if (difference < 0) losses += 1; else ties += 1;
  }
  return { umbraBetterTasks: wins, piBetterTasks: losses, tiedTasks: ties, pValue: signTest(wins, losses) };
}

/**
 * Lists the failed cells with a one line reason each.
 * @param cells - every cell of the run
 */
function failedCells(cells) {
  return cells.filter((c) => !c.result.pass).map((c) => {
    const r = c.result;
    const flags = [r.timedOut ? "timed out" : "", r.stepLimitHit ? "step limit" : "", r.windowExceededCount ? `${r.windowExceededCount} requests over window` : ""].filter(Boolean);
    return { taskId: r.taskId, agent: r.agent, rep: r.rep, score: r.score, reason: `${flags.length ? `[${flags.join(", ")}] ` : ""}${r.detail}`.replace(/\s+/g, " ").slice(0, 300) };
  }).sort((a, b) => a.taskId.localeCompare(b.taskId) || a.agent.localeCompare(b.agent));
}

/**
 * Builds each agent's scorecard and the head to head rows for a set of cells: the metric rows,
 * one pass rate row per category (judged against the extra pi reps where pi's band is 0), and the
 * session rows. The prediction command calls it on drawn cells (task-2766).
 * @param cells - the Umbra and pi cells of one run or pool
 * @param extraPi - the pi cells of the extra run, renumbered, or an empty list
 */
export function headToHeadRowsFor(cells, extraPi = []) {
  const agents = [...new Set(cells.map((c) => c.result.agent))].sort();
  const cards = Object.fromEntries(agents.map((agent) => [agent, agentScorecard(cells.filter((c) => c.result.agent === agent))]));
  const repCards = scorecardsPerRep(cells, agents);
  if (!(cards.umbra && cards.pi)) return { cards, rows: [] };
  const rows = [...HEAD_TO_HEAD.map((metric) => headToHeadRow(repCards, metric)), ...categoryRows(cards, repCards).map((row) => withExtraPiReps(row, cells, repCards, extraPi)), ...groupRows(cards, repCards), ...sessionRows(cards, repCards)];
  return { cards, rows };
}

/**
 * Computes the scorecard object of a run. A run that measured Umbra only is compared with pi's
 * cells from the reference run. A list of run ids pools their Umbra cells as one run.
 * @param runId - the run id, or a list of run ids to pool
 * @param referenceRunId - the pi reference run id, or null for the default
 * @param zeroBandRunId - a run of more pi reps for the category rows where pi's band is 0, or null
 * @param referenceAgent - the agent compared with Umbra in place of pi, or null for pi
 */
export function buildScorecard(runId, referenceRunId = null, zeroBandRunId = null, referenceAgent = null) {
  const pooled = Array.isArray(runId);
  const { cells, referenceRunId: reference } = scorecardCells(pooled && runId.length === 1 ? runId[0] : runId, referenceRunId, referenceAgent);
  const meta = readJson(path.join(runDir(pooled ? runId[0] : runId), "run.json"), {});
  const referenceMeta = reference ? readJson(path.join(runDir(reference), "run.json"), {}) : null;
  const agents = [...new Set(cells.map((c) => c.result.agent))].sort();
  const extraPi = !referenceAgent && agents.includes("umbra") && agents.includes("pi") ? extraPiCells(zeroBandRunId, cells) : [];
  const { cards, rows } = headToHeadRowsFor(cells, extraPi);
  const both = cards.umbra && cards.pi;
  const reps = Object.fromEntries(agents.map((agent) => [agent, new Set(cells.filter((c) => c.result.agent === agent).map((c) => c.result.rep)).size]));
  const multiRep = Math.max(0, ...Object.values(reps)) > 1;
  const hardCells = cells.filter((c) => c.result.category === "hard");
  return {
    runId: pooled ? `pool of ${runId.join(", ")}` : runId, pooledRuns: pooled ? runId : null, meta, referenceRunId: reference, referenceMeta, zeroBandRunId: extraPi.length ? zeroBandRunId : null, cellCount: cells.length, agents, reps, cards, headToHead: rows,
    signTest: multiRep ? pairedSignTest(cells) : null, hardSignTest: multiRep && hardCells.length ? pairedSignTest(hardCells) : null,
    bootstrap: both && multiRep ? bootstrapIntervals(cells) : null,
    umbraBehind: rows.filter((row) => row.behind).map((row) => row.label), failed: failedCells(cells),
    referenceAgent, cellsForSections: referenceAgent ? cells : null,
  };
}

/**
 * Builds the scorecard, writes scorecard.json and scorecard.md into the run folder, and returns
 * the markdown. With a comparison run, its head to head values are shown beside this run's. With
 * a pool of runs, their Umbra cells are scored as one run and the files go into the folder
 * `pool-<run id>+<run id>`.
 * @param runId - the run id, or a list of run ids to pool
 * @param compareRunId - another run id, or null
 * @param referenceRunId - the pi reference run id, or null for the default
 * @param zeroBandRunId - a run of more pi reps for the category rows where pi's band is 0, or null
 * @param referenceAgent - the agent compared with Umbra in place of pi (task-3017), or null for pi.
 *   Its cells are scored in pi's place, the markdown names it where it would name pi, and the cost,
 *   window task and per task sections are added.
 */
export function writeReport(runId, compareRunId, referenceRunId = null, zeroBandRunId = null, referenceAgent = null) {
  const { cellsForSections, ...scorecard } = buildScorecard(runId, referenceRunId, zeroBandRunId, referenceAgent);
  const comparison = compareRunId ? buildScorecard(compareRunId, referenceRunId, zeroBandRunId, referenceAgent) : null;
  if (comparison) delete comparison.cellsForSections;
  const rendered = renderMarkdown(scorecard, comparison);
  const markdown = referenceAgent ? withReferenceAgent(rendered, cellsForSections, scorecard.meta, referenceAgent) : rendered;
  const folder = runDir(Array.isArray(runId) ? `pool-${runId.join("+")}` : runId);
  fs.mkdirSync(folder, { recursive: true });
  writeJson(path.join(folder, "scorecard.json"), comparison ? { ...scorecard, comparedWith: comparison } : scorecard);
  fs.writeFileSync(path.join(folder, "scorecard.md"), markdown);
  return markdown;
}

/**
 * Renames pi to the reference agent in a rendered scorecard, puts the reference agent's version in
 * the header where pi's version was, and appends the Anthropic sections.
 * @param markdown - the scorecard markdown
 * @param cells - the scorecard's cells
 * @param meta - the run's run.json, with model and versions
 * @param referenceAgent - the agent in pi's place
 */
function withReferenceAgent(markdown, cells, meta, referenceAgent) {
  const label = AGENT_LABELS[referenceAgent] || referenceAgent;
  const versioned = markdown.replace(`, pi ${meta.versions?.pi || "?"}.`, `, pi ${meta.versions?.[referenceAgent] || "?"}.`);
  return `${versioned.replace(/\bpi\b/g, label)}\n\n${anthropicSections(cells, meta.model, label)}`;
}
