// Writes a memory eval run into the hill climb record (task-2987): one `vN/` folder per round with
// change.md, results.jsonl (one row per scenario and rep), summary.json and traces/, and keeps
// `_state.json` with the fixed train and test ids. The layout is the hillclimb guide's.
//
//   node evals/run.mjs climbrecord <run id> --flow <dir> --round <baseline|vN> --change "<one line>" [--layer 1]

import fs from "node:fs";
import path from "node:path";
import { loadRunCells, runDir } from "../repositories/runRepository.mjs";
import { loadAllTasks } from "../repositories/taskRepository.mjs";
import { readJson, writeJson } from "../utils/files.mjs";
import { cellMeasures } from "./memoryReport.mjs";

/**
 * The trace of a test phase: the trajectory's messages as the guide's turns.
 * @param phase - the phase result
 */
function phaseTrace(phase) {
  if (!phase?.trajectoryPath || !fs.existsSync(phase.trajectoryPath)) return [];
  const trajectory = readJson(phase.trajectoryPath, { messages: [] });
  const turns = [];
  for (const m of trajectory.messages || []) {
    if (m.role === "system") turns.push({ role: "system", content: m.content });
    else if (m.role === "user") turns.push({ role: "user", content: m.content });
    else if (m.role === "assistant") {
      turns.push({ role: "assistant", content: m.content || "" });
      for (const call of m.tool_calls || []) turns.push({ role: "tool_call", name: call.name, content: JSON.stringify(call.arguments) });
    } else if (m.role === "tool") turns.push({ role: "tool_result", content: m.content });
  }
  return turns;
}

/**
 * The rows and traces of a model run.
 * @param runId - the run id
 * @param tasks - the memory scenarios by id
 */
function modelRows(runId, tasks) {
  const rows = [];
  const traces = [];
  for (const cell of loadRunCells(runId)) {
    const r = cell.result;
    const task = tasks.get(r.taskId);
    if (!task) continue;
    const measures = cellMeasures(cell, task.markers?.[0] || "");
    const test = (r.phases || []).filter((p) => p.test);
    const testRequests = cell.requests.filter((q) => q.kind === "chat" && test.some((p) => p.index === q.phase));
    const usage = { input_tokens: testRequests.reduce((s, q) => s + (q.usage?.prompt_tokens || 0), 0), output_tokens: testRequests.reduce((s, q) => s + (q.usage?.completion_tokens || 0), 0), cache_read_input_tokens: testRequests.reduce((s, q) => s + (q.usage?.cached_tokens || 0), 0) };
    rows.push({ prompt_id: r.taskId, rep: r.rep - 1, prompt: test[0] ? task.phases[test[0].index].prompt : "", tags: [task.family, task.cue, task.split], grade: { pass: r.pass ? 1 : 0, covered: measures.covered ? 1 : 0 }, model: "ninfer-qwen3.8-27b-coletti-v9", latency_s: test.reduce((s, p) => s + (p.wallMs || 0), 0) / 1000, tool_calls: test.reduce((s, p) => s + (p.toolCalls || 0), 0), usage, meta: { detail: r.detail, steps: measures.steps, blockChars: measures.blockChars, firstRequestMs: measures.firstRequestMs, arm: r.memoryArm } });
    traces.push({ id: r.taskId, rep: r.rep - 1, turns: test.flatMap((p) => phaseTrace(p)) });
  }
  return { rows, traces };
}

/**
 * The rows of a layer 1 run: one per scenario, graded on whether the marker's window ranked in
 * the top 10 and on its reciprocal rank.
 * @param runId - the run id
 * @param tasks - the memory scenarios by id
 */
function retrievalRows(runId, tasks) {
  const data = readJson(path.join(runDir(runId), "retrieval.json"));
  const rows = data.rows.filter((x) => tasks.has(x.id)).map((x) => ({ prompt_id: x.id, rep: 0, prompt: tasks.get(x.id).phases.find((p) => p.test)?.prompt || "", tags: [x.family, x.cue, x.split], grade: { recall10: x.rank > 0 && x.rank <= 10 ? 1 : 0, mrr: x.rank ? 1 / x.rank : 0 }, model: "n/a", latency_s: (x.ms || 0) / 1000, meta: { rank: x.rank, hitConfidence: x.hitConfidence, topConfidence: x.topConfidence } }));
  return { rows, traces: [] };
}

/**
 * Writes one round of the record and updates `_state.json`.
 * @param options - { runId, flow, round, change, layer }
 */
export function writeClimbRound(options) {
  const tasks = new Map(loadAllTasks().filter((t) => t.category === "memory").map((t) => [t.id, t]));
  const dir = path.join(options.flow, options.round);
  fs.mkdirSync(path.join(dir, "traces"), { recursive: true });
  const { rows, traces } = options.layer === "1" ? retrievalRows(options.runId, tasks) : modelRows(options.runId, tasks);
  fs.writeFileSync(path.join(dir, "results.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  for (const t of traces) writeJson(path.join(dir, "traces", `${t.id}_rep${t.rep}.json`), t.turns);
  const settings = readJson(path.join(runDir(options.runId), "run.json"), {}).umbraBuild?.settings || readJson(path.join(runDir(options.runId), "retrieval.json"), {}).settings || [];
  writeJson(path.join(dir, "summary.json"), { description: options.change, target: "code", run: options.runId, layer: options.layer || "2", settings });
  if (!fs.existsSync(path.join(dir, "change.md"))) fs.writeFileSync(path.join(dir, "change.md"), `# ${options.round}\n\n${options.change}\n\nRun: ${options.runId}. Settings: ${settings.join("; ") || "defaults"}\n`);
  const statePath = path.join(options.flow, "_state.json");
  const all = [...tasks.values()];
  const state = readJson(statePath, { reps: 3, goal: { target: "pass", direction: "higher", hold: ["covered"] }, approve_each_round: false, train_ids: all.filter((t) => t.split === "train").map((t) => t.id), test_ids: all.filter((t) => t.split === "test").map((t) => t.id), metrics: [{ id: "pass", kind: "binary", label: "Pass" }, { id: "covered", kind: "binary", label: "Marker in a request" }, { id: "recall10", kind: "binary", label: "Recall at 10 (layer 1)" }, { id: "mrr", kind: "float", label: "MRR (layer 1)" }] });
  state.current_round = options.round;
  writeJson(statePath, state);
  return `${rows.length} rows written to ${dir}`;
}
