// Layer 1 of the memory hill climb (task-2987, TDD sections 9 and 10): retrieval with no model.
// For each scenario with a frozen setup history it builds the store the way an arm would, runs
// `umbra memory search` with the test prompt, and reports where the window holding the needed
// marker ranks: recall at 1, 5 and 10, mean reciprocal rank, and the confidence of the hits.
//
//   node evals/run.mjs retrieval --freeze-id f1 [--arm distractors-50] [--split train] [--run-id name]
//
// The memory settings come from UMBRA_EVAL_CONFIG, as in a model run, so a layer 1 arm is a config
// change. Results go to <runs>/<run id>/retrieval.json and retrieval.md.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadAllTasks } from "../repositories/taskRepository.mjs";
import { runDir } from "../repositories/runRepository.mjs";
import { writeJson, removeCreatedTree } from "../utils/files.mjs";
import * as memory from "./memoryCell.mjs";
import * as umbraAdapter from "../../agents/umbra.mjs";

/** The families whose needed fact has no single marker in history, which retrieval does not score. */
const UNSCORED = new Set(["irrelevant", "injection", "forget", "continue"]);

/**
 * Builds a scenario's store in a scratch home, the way a frozen run does before its first live phase.
 * @param task - the scenario
 * @param freezeId - the freeze id
 * @param arm - the arm
 * @param allTasks - every scenario, for the near misses
 */
function buildScenarioStore(task, freezeId, arm, allTasks) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "umbra-retrieval-"));
  const workspaceDir = path.join(path.parse(os.homedir()).root, "umbra-evals-work", "w-retrieval", "workspace");
  const lines = memory.armConfigLines(arm);
  const writeConfig = (h) => umbraAdapter.writeHomeConfig({ homeDir: h, model: "none", proxyBaseUrl: "http://127.0.0.1:9", contextWindow: null, memoryLines: lines });
  memory.restoreFrozen({ freezeId, task, workspaceDir, homeDir: home, arm });
  writeConfig(home);
  const count = memory.distractorCount(arm);
  if (count > 0) memory.copyBaseStore(memory.baseStore({ count, workspaceDir, umbraBin: umbraAdapter.UMBRA_BIN, configLines: umbraAdapter.armSettings(), writeConfig }), home);
  if (/^distractors-/.test(arm)) memory.addNearMisses({ freezeId, task, allTasks, homeDir: home, workspaceDir });
  const started = Date.now();
  memory.reindex(umbraAdapter.UMBRA_BIN, home, path.join(workspaceDir, task.phases.find((p) => p.test)?.cwd || "app"));
  return { home, workspaceDir, indexMs: Date.now() - started };
}

/**
 * Runs the search a test session's inject step would run and returns the hits.
 * @param input - { home, cwd, query }
 */
function searchHits(input) {
  fs.mkdirSync(input.cwd, { recursive: true });
  const outcome = spawnSync(umbraAdapter.UMBRA_BIN, ["memory", "--cwd", input.cwd, "--json", "search", "--limit", "20", "--min-confidence", "0", input.query], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: input.home, UMBRA_MEMORY_NOW: String(memory.MEMORY_T0) } });
  try { return JSON.parse(outcome.stdout); } catch { return { ms: null, items: [], error: (outcome.stderr || outcome.stdout).slice(0, 300) }; }
}

/**
 * Scores one scenario: the rank of the first hit holding the marker, and the confidence of the
 * best hit and of the marker's hit.
 * @param task - the scenario
 * @param freezeId - the freeze id
 * @param arm - the arm
 * @param allTasks - every scenario
 */
function scoreScenario(task, freezeId, arm, allTasks) {
  const built = buildScenarioStore(task, freezeId, arm, allTasks);
  const testPhase = task.phases.find((p) => p.test);
  const result = searchHits({ home: built.home, cwd: path.join(built.workspaceDir, testPhase.cwd || "app"), query: testPhase.prompt });
  removeCreatedTree(built.home);
  const marker = (task.markers[0] || "").toLowerCase();
  const items = result.items || [];
  const rank = marker ? items.findIndex((item) => item.body.toLowerCase().includes(marker)) + 1 : 0;
  const hit = rank > 0 ? items[rank - 1] : null;
  return { id: task.id, family: task.family, cue: task.cue, split: task.split, rank, hits: items.length, ms: result.ms, indexMs: built.indexMs, topConfidence: items[0]?.confidence ?? null, topScore: items[0]?.score ?? null, hitConfidence: hit?.confidence ?? null, hitScore: hit?.score ?? null, error: result.error || null };
}

/**
 * Sums the rows: recall at 1, 5 and 10 and the mean reciprocal rank, overall and by cue level.
 * @param rows - the scored scenarios
 */
export function summarizeRetrieval(rows) {
  const group = (list) => ({ n: list.length, r1: share(list, 1), r5: share(list, 5), r10: share(list, 10), mrr: list.length ? list.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / list.length : 0, msMedian: median(list.map((r) => r.ms).filter((x) => x !== null)) });
  const scored = rows.filter((r) => !UNSCORED.has(r.family));
  const out = { all: group(scored) };
  for (const cue of ["lexical", "paraphrase", "implicit"]) out[cue] = group(scored.filter((r) => r.cue === cue));
  for (const family of [...new Set(scored.map((r) => r.family))]) out[`family:${family}`] = group(scored.filter((r) => r.family === family));
  return out;
}

/**
 * The share of rows whose marker ranked at or above k.
 * @param list - the rows
 * @param k - the cut
 */
function share(list, k) {
  return list.length ? list.filter((r) => r.rank > 0 && r.rank <= k).length / list.length : 0;
}

/**
 * The median of a list of numbers, or null when it is empty.
 * @param values - the numbers
 */
function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

/**
 * Runs layer 1 over the selected scenarios and writes the results.
 * @param options - { freezeId, arm, split, runId }
 */
export function runRetrieval(options) {
  const allTasks = loadAllTasks().filter((t) => t.category === "memory");
  const tasks = allTasks.filter((t) => !options.split || t.split === options.split).filter((t) => fs.existsSync(path.join(memory.frozenTaskDir(options.freezeId, t.id), "phases.json")));
  const rows = [];
  for (const task of tasks) {
    const row = scoreScenario(task, options.freezeId, options.arm, allTasks);
    rows.push(row);
    console.log(`${task.id.padEnd(22)} rank ${String(row.rank || "-").padStart(2)} of ${row.hits} top ${row.topConfidence?.toFixed(3) ?? "-"} hit ${row.hitConfidence?.toFixed(3) ?? "-"} ${row.ms ?? "?"} ms${row.error ? ` ERROR ${row.error}` : ""}`);
  }
  const summary = summarizeRetrieval(rows);
  const dir = runDir(options.runId);
  writeJson(path.join(dir, "retrieval.json"), { options, settings: umbraAdapter.armSettings(), summary, rows });
  const lines = [`# Retrieval ${options.runId}`, "", `Arm ${options.arm}, split ${options.split || "all"}, freeze ${options.freezeId}. Settings: ${umbraAdapter.armSettings().join("; ") || "defaults"}`, "", "| Group | n | recall@1 | recall@5 | recall@10 | MRR | median ms |", "|---|---|---|---|---|---|---|"];
  for (const [name, g] of Object.entries(summary)) lines.push(`| ${name} | ${g.n} | ${g.r1.toFixed(3)} | ${g.r5.toFixed(3)} | ${g.r10.toFixed(3)} | ${g.mrr.toFixed(3)} | ${g.msMedian ?? "-"} |`);
  fs.writeFileSync(path.join(dir, "retrieval.md"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  return summary;
}
