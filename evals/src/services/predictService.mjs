// Predicts how often a pair of full runs would have an empty list "Rows where Umbra is behind pi"
// (task-2766, advice task-2802). Cells are independent, so a full run is a draw of 3 cells per
// task: the command draws two runs from the Umbra cells of one binary and configuration, scores
// each run and their pool with the scorecard's own rows, and counts the draws where every list
// is empty.

import { scorecardCells } from "./scorecardCells.mjs";
import { extraPiCells, headToHeadRowsFor } from "./scorecardService.mjs";

/** Reps per task in a full run. */
const REPS = 3;
/** pi's reasoning tokens per rep in the reference run, the value the reasoning row is judged on. */
const REASONING_KEY = "overall.reasoningTokens";

/**
 * A small seeded random number generator (mulberry32), so a prediction can be repeated.
 * @param seed - a 32 bit integer
 */
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Groups the Umbra cells by task, with each task's failure rate. Outside the hard tier, where one
 * failed cell can list a row, the rate is (failures + prior) / (cells + 1), so with a prior above 0
 * a task with no failure on record still fails now and then.
 * @param cells - the Umbra cells
 * @param prior - the failures added to each task outside the hard tier
 */
function tasksOf(cells, prior) {
  const tasks = {};
  for (const cell of cells) (tasks[cell.result.taskId] ||= { category: cell.result.category, passed: [], failed: [] })[cell.result.pass ? "passed" : "failed"].push(cell);
  for (const task of Object.values(tasks)) {
    const total = task.passed.length + task.failed.length;
    task.failRate = task.category === "hard" ? task.failed.length / total : (task.failed.length + prior) / (total + 1);
  }
  return tasks;
}

/**
 * Draws one cell of a task: a failure with the task's failure rate, then a cell of that outcome.
 * A failure drawn for a task with no failed cell on record is a passing cell marked failed.
 * @param task - the task's cells and failure rate
 * @param random - the random number generator
 * @param rep - the rep number to give the drawn cell
 */
function drawCell(task, random, rep) {
  const fails = random() < task.failRate;
  const pool = fails && task.failed.length ? task.failed : fails ? task.passed : task.passed.length ? task.passed : task.failed;
  const cell = pool[Math.floor(random() * pool.length)];
  const result = { ...cell.result, rep, pass: fails ? false : cell.result.pass };
  return { ...cell, result };
}

/**
 * Draws one full run: 3 cells for every task, numbered from `firstRep`.
 * @param tasks - the tasks from `tasksOf`
 * @param random - the random number generator
 * @param firstRep - the first rep number
 */
function drawRun(tasks, random, firstRep) {
  const cells = [];
  for (const task of Object.values(tasks)) for (let rep = 0; rep < REPS; rep += 1) cells.push(drawCell(task, random, firstRep + rep));
  return cells;
}

/**
 * Scores a drawn set of Umbra cells against the pi cells and returns the listed rows and the
 * reasoning tokens per rep.
 * @param umbra - the drawn Umbra cells
 * @param pi - the pi reference cells
 * @param extraPi - the extra pi cells
 */
function score(umbra, pi, extraPi) {
  const { rows } = headToHeadRowsFor([...umbra, ...pi], extraPi);
  return { behind: rows.filter((row) => row.behind).map((row) => row.label), reasoning: rows.find((row) => row.key === REASONING_KEY)?.umbra ?? null };
}

/**
 * Returns the mean and standard deviation of a list of numbers.
 * @param values - the numbers
 */
function spread(values) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return { mean, sd: Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, values.length - 1)) };
}

/**
 * Runs the prediction and returns its markdown.
 * @param runIds - the Umbra runs of one binary and configuration
 * @param options - { referenceRunId, zeroBandRunId, draws, seed, prior }
 */
export function writePrediction(runIds, options = {}) {
  const { cells } = scorecardCells(runIds, options.referenceRunId || null);
  const pi = cells.filter((c) => c.result.agent === "pi");
  const extraPi = extraPiCells(options.zeroBandRunId || null, cells);
  const prior = options.prior ?? 0.5;
  const tasks = tasksOf(cells.filter((c) => c.result.agent === "umbra"), prior);
  const piTasks = new Set(pi.map((c) => c.result.taskId));
  const draws = options.draws || 300;
  const random = seededRandom(options.seed || 2766);
  const counts = {};
  const reasoning = [];
  let clean = 0, cleanRuns = 0;
  for (let draw = 0; draw < draws; draw += 1) {
    const a = drawRun(tasks, random, 1), b = drawRun(tasks, random, REPS + 1);
    const results = [score(a, pi, extraPi), score(b.map((c) => ({ ...c, result: { ...c.result, rep: c.result.rep - REPS } })), pi, extraPi), score([...a, ...b], pi, extraPi)];
    for (const label of new Set(results.flatMap((r) => r.behind))) counts[label] = (counts[label] || 0) + 1;
    cleanRuns += results.slice(0, 2).filter((r) => !r.behind.length).length;
    if (results.every((r) => !r.behind.length)) clean += 1;
    reasoning.push(results[0].reasoning, results[1].reasoning);
  }
  return render({ runIds, prior, draws, clean, cleanRuns, counts, reasoning: spread(reasoning.filter(Number.isFinite)), tasks, missing: [...piTasks].filter((t) => !tasks[t]) });
}

/**
 * Renders the prediction as markdown.
 * @param p - the counts the prediction gathered
 */
function render(p) {
  const share = (n, of) => `${((100 * n) / of).toFixed(1)}%`;
  const risky = Object.entries(p.tasks).filter(([, t]) => t.category !== "hard" && t.failed.length).map(([id, t]) => `| ${id} | ${t.category} | ${t.failed.length} of ${t.failed.length + t.passed.length} | ${share(t.failRate, 1)} |`);
  const listed = Object.entries(p.counts).sort((x, y) => y[1] - x[1]).map(([label, n]) => `| ${label} | ${share(n, p.draws)} |`);
  return [
    `# Prediction: ${p.runIds.join(", ")}`, "",
    `${p.draws} drawn pairs of full runs, ${REPS} cells per task, from ${Object.keys(p.tasks).length} tasks. Outside the hard tier a task fails at (failures + ${p.prior}) / (cells + 1).${p.missing.length ? ` Tasks with no Umbra cell, left out: ${p.missing.join(", ")}.` : ""}`, "",
    `- Pairs with an empty list in both runs and the pool: ${share(p.clean, p.draws)}`,
    `- Single runs with an empty list: ${share(p.cleanRuns, 2 * p.draws)}`,
    `- Reasoning tokens per rep in one run: mean ${Math.round(p.reasoning.mean).toLocaleString("en-US")}, standard deviation ${Math.round(p.reasoning.sd).toLocaleString("en-US")}; mean plus 2 standard deviations ${Math.round(p.reasoning.mean + 2 * p.reasoning.sd).toLocaleString("en-US")}`, "",
    "| Row listed in a run or the pool | Share of pairs |", "|---|---|", ...listed, "",
    "| Task outside the hard tier with a failure on record | Category | Failed | Rate used |", "|---|---|---|---|", ...risky, "",
  ].join("\n");
}
