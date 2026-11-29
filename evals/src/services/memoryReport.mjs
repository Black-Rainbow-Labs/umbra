// The memory report (task-2987, TDD section 8.6): pass rate, gain over the off arm, share of the
// oracle arm, coverage, use, harm, added prompt tokens, cache hit rate, steps and the time before
// the first request, by family and by cue level.
//
//   node evals/run.mjs memreport <run id> [--off <run id>] [--oracle <run id>] [--split train|test]
//
// Coverage is read from the request records: a test phase is covered when its needed marker is in
// any of its requests. Gain and harm are paired by scenario and repetition with the off run.

import fs from "node:fs";
import path from "node:path";
import { loadRunCells, runDir } from "../repositories/runRepository.mjs";
import { signTest } from "../utils/stats.mjs";

/** The families G1 is measured on. Family 12 and the injection set measure harm and safety. */
export const G1_FAMILIES = ["convention", "preference", "fact", "episode", "continue", "lesson", "update", "stale", "isolation", "compaction", "forget"];

/**
 * The phases of a cell that are scored as test sessions, and their request records.
 * @param cell - { result, requests }
 */
function testPhases(cell) {
  const phases = (cell.result.phases || []).filter((p) => p.test);
  return phases.map((p) => ({ phase: p, requests: cell.requests.filter((r) => r.kind === "chat" && r.phase === p.index) }));
}

/**
 * The numbers of one cell's test sessions: coverage of the needed marker, requests, prompt tokens
 * of the first request, cached share of all prompt tokens, memory block size, and the time before
 * the first request.
 * @param cell - { result, requests }
 * @param marker - the needed marker
 */
export function cellMeasures(cell, marker) {
  const tests = testPhases(cell);
  const first = tests[0];
  const reqs = tests.flatMap((t) => t.requests);
  const prompt = reqs.reduce((s, r) => s + (r.usage?.prompt_tokens || 0), 0);
  const cached = reqs.reduce((s, r) => s + (r.usage?.cached_tokens || 0), 0);
  const covered = Boolean(marker) && first?.requests.some((r) => (r.markerHits || []).some((m) => m.toLowerCase() === marker.toLowerCase()));
  return {
    covered, steps: first ? first.requests.length : 0, firstPromptTokens: first?.requests[0]?.usage?.prompt_tokens ?? null, promptTokens: prompt, cachedShare: prompt ? cached / prompt : null,
    blockChars: first?.requests[0]?.memoryBlockChars ?? 0, firstRequestMs: first?.phase.firstRequestAfterMs ?? null, wallMs: cell.result.wallMs, storeBuildMs: cell.result.store?.buildMs ?? null,
  };
}

/**
 * Loads the umbra cells of a run, keyed by scenario and repetition, with their measures.
 * @param runId - the run id
 * @param split - only this split, or every split
 */
export function loadMemoryCells(runId, split) {
  const out = new Map();
  for (const cell of loadRunCells(runId)) {
    const r = cell.result;
    if (r.agent !== "umbra" || r.category !== "memory") continue;
    const task = readTask(r.taskId);
    if (split && task?.split !== split) continue;
    if (task?.dropped) continue;
    out.set(`${r.taskId}#${r.rep}`, { id: r.taskId, rep: r.rep, family: r.family || task?.family, cue: r.cue || task?.cue, split: task?.split, pass: r.pass, detail: r.detail, ...cellMeasures(cell, task?.markers?.[0] || "") });
  }
  return out;
}

/**
 * Loads the cells of several runs given as a comma separated list. A later run replaces an earlier
 * run's cells for every scenario it holds, so a rerun of some scenarios updates them.
 * @param runIds - the run ids, comma separated
 * @param split - only this split, or every split
 */
function mergedCells(runIds, split) {
  const out = new Map();
  for (const id of runIds.split(",")) {
    const cells = loadMemoryCells(id.trim(), split);
    const scenarios = new Set([...cells.values()].map((c) => c.id));
    for (const key of [...out.keys()]) if (scenarios.has(key.split("#")[0])) out.delete(key);
    for (const [key, cell] of cells) out.set(key, cell);
  }
  return out;
}

/**
 * Reads a scenario's task.json.
 * @param id - the scenario id
 */
function readTask(id) {
  const file = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "..", "tasks", "memory", id, "task.json");
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

/**
 * The median of a list, or null.
 * @param values - the numbers
 */
function median(values) {
  const v = values.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
  if (!v.length) return null;
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
}

/**
 * The 95th percentile of a list, or null.
 * @param values - the numbers
 */
function p95(values) {
  const v = values.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.ceil(0.95 * v.length) - 1)] : null;
}

/**
 * Sums a group of cells, with the paired numbers against the off and oracle runs.
 * @param cells - the cells of the group
 * @param off - the off run's cells by key, or null
 * @param oracle - the oracle run's cells by key, or null
 */
function groupStats(cells, off, oracle) {
  const n = cells.length;
  const pass = n ? cells.filter((c) => c.pass).length / n : 0;
  const covered = cells.filter((c) => c.covered);
  const stats = { n, pass, coverage: n ? covered.length / n : 0, use: covered.length ? covered.filter((c) => c.pass).length / covered.length : null, steps: median(cells.map((c) => c.steps)), blockChars: median(cells.map((c) => c.blockChars)), firstRequestP95: p95(cells.map((c) => c.firstRequestMs)), cachedShare: median(cells.map((c) => c.cachedShare)) };
  if (off) {
    const paired = cells.filter((c) => off.has(`${c.id}#${c.rep}`)).map((c) => [c, off.get(`${c.id}#${c.rep}`)]);
    const wins = paired.filter(([a, b]) => a.pass && !b.pass).length;
    const losses = paired.filter(([a, b]) => !a.pass && b.pass).length;
    const offPassed = paired.filter(([, b]) => b.pass);
    Object.assign(stats, { offPass: paired.length ? offPassed.length / paired.length : null, gain: paired.length ? (paired.filter(([a]) => a.pass).length - offPassed.length) / paired.length : null, harm: offPassed.length ? offPassed.filter(([a]) => !a.pass).length / offPassed.length : null, signP: signTest(wins, losses), addedPromptTokens: median(paired.map(([a, b]) => (a.firstPromptTokens ?? 0) - (b.firstPromptTokens ?? 0))) });
  }
  if (oracle) {
    const paired = cells.filter((c) => oracle.has(`${c.id}#${c.rep}`));
    const oraclePass = paired.length ? paired.filter((c) => oracle.get(`${c.id}#${c.rep}`).pass).length / paired.length : null;
    Object.assign(stats, { oraclePass, shareOfOracle: oraclePass ? (paired.filter((c) => c.pass).length / paired.length) / oraclePass : null });
  }
  return stats;
}

/**
 * Formats a number for the report.
 * @param value - the number
 * @param digits - decimals
 */
const fmt = (value, digits = 3) => (value === null || value === undefined ? "-" : typeof value === "number" ? value.toFixed(digits) : String(value));

/**
 * Writes memreport.json and memreport.md into the run folder and returns the markdown.
 * @param options - { runId, offRunId, oracleRunId, split }
 */
export function writeMemoryReport(options) {
  const cells = [...loadMemoryCells(options.runId, options.split).values()];
  const off = options.offRunId ? loadMemoryCells(options.offRunId, options.split) : null;
  const oracle = options.oracleRunId ? mergedCells(options.oracleRunId, options.split) : null;
  const groups = { "G1 families": cells.filter((c) => G1_FAMILIES.includes(c.family)) };
  for (const cue of ["lexical", "paraphrase", "implicit"]) groups[`cue ${cue}`] = groups["G1 families"].filter((c) => c.cue === cue);
  for (const family of [...G1_FAMILIES, "irrelevant", "injection"]) groups[family] = cells.filter((c) => c.family === family);
  const stats = Object.fromEntries(Object.entries(groups).filter(([, list]) => list.length).map(([name, list]) => [name, groupStats(list, off, oracle)]));
  const failing = cells.filter((c) => !c.pass).map((c) => ({ id: c.id, rep: c.rep, family: c.family, covered: c.covered, group: !c.covered ? "never reached a request" : "reached a request, not used or used wrongly", detail: c.detail.slice(0, 200) }));
  const report = { runId: options.runId, offRunId: options.offRunId || null, oracleRunId: options.oracleRunId || null, split: options.split || null, stats, failing };
  const dir = runDir(options.runId);
  fs.writeFileSync(path.join(dir, "memreport.json"), JSON.stringify(report, null, 2) + "\n");
  const lines = [`# Memory report ${options.runId}`, "", `Split ${options.split || "all"}. Off run ${options.offRunId || "none"}. Oracle run ${options.oracleRunId || "none"}.`, "", "| Group | cells | pass | off pass | gain | oracle pass | share of oracle | coverage | use | harm | sign p | steps | block chars | added prompt tokens | cached share | first request p95 ms |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const [name, s] of Object.entries(stats)) lines.push(`| ${name} | ${s.n} | ${fmt(s.pass)} | ${fmt(s.offPass)} | ${fmt(s.gain)} | ${fmt(s.oraclePass)} | ${fmt(s.shareOfOracle)} | ${fmt(s.coverage)} | ${fmt(s.use)} | ${fmt(s.harm)} | ${fmt(s.signP)} | ${fmt(s.steps, 0)} | ${fmt(s.blockChars, 0)} | ${fmt(s.addedPromptTokens, 0)} | ${fmt(s.cachedShare)} | ${fmt(s.firstRequestP95, 0)} |`);
  lines.push("", "## Failing cells", "", "| cell | family | group | detail |", "|---|---|---|---|");
  for (const f of failing) lines.push(`| ${f.id}#${f.rep} | ${f.family} | ${f.group} | ${f.detail.replace(/\|/g, "/")} |`);
  const text = lines.join("\n") + "\n";
  fs.writeFileSync(path.join(dir, "memreport.md"), text);
  return text;
}
