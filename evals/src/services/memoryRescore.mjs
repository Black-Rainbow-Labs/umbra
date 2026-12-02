// Scores the finished cells of a run again with the tasks' current checks (task-2987; every
// category and agent since task-3158, for the plan tier's verifier reviews).
// A change that only corrects a check needs no new model run: every cell keeps its final workspace,
// its phase results and its request records, which is all a verifier reads. The verdict the run
// first wrote is kept in result.json as `firstVerdict`.
//
//   node evals/run.mjs rescore <run id>

import fs from "node:fs";
import path from "node:path";
import { runDir } from "../repositories/runRepository.mjs";
import { loadAllTasks } from "../repositories/taskRepository.mjs";
import { readJson, readJsonl, writeJson } from "../utils/files.mjs";
import { runVerifier } from "./cellService.mjs";
import * as umbraAdapter from "../../agents/umbra.mjs";

/**
 * Scores every finished cell of a run again and prints the cells whose verdict changed.
 * @param runId - the run id
 */
export async function rescoreRun(runId) {
  const tasks = new Map(loadAllTasks().map((t) => [t.id, t]));
  const root = path.join(runDir(runId), "cells");
  const counts = { total: 0, changed: 0 };
  for (const taskId of fs.readdirSync(root)) {
    const task = tasks.get(taskId);
    if (!task) continue;
    for (const agent of fs.readdirSync(path.join(root, taskId))) {
      for (const rep of fs.readdirSync(path.join(root, taskId, agent))) await rescoreCell(task, agent, path.join(root, taskId, agent, rep), counts);
    }
  }
  console.log(`rescored ${counts.total} cells of ${runId}, ${counts.changed} changed`);
}

/**
 * Scores one finished cell again from its saved workspace and writes the new verdict, keeping the
 * first one as `firstVerdict`. The window and isolation rules apply as they did in the run.
 * @param task - the EvalTask
 * @param agent - the agent name
 * @param dir - the cell folder
 * @param counts - { total, changed }, updated
 */
async function rescoreCell(task, agent, dir, counts) {
  const file = path.join(dir, "result.json");
  if (!fs.existsSync(file)) return;
  const result = readJson(file);
  const verdict = await runVerifier(task, path.join(dir, "workspace"), { task, agent, phases: result.phases, requests: readJsonl(path.join(dir, "requests.jsonl")), taskDir: task.dir, homeDir: path.join(dir, "home"), umbraBin: umbraAdapter.UMBRA_BIN });
  counts.total += 1;
  if (verdict.pass !== result.verifierPass || verdict.score !== result.score) {
    counts.changed += 1;
    console.log(`${task.id}/${agent}#${path.basename(dir)}: ${result.pass ? "PASS" : "FAIL"} -> ${verdict.pass ? "PASS" : "FAIL"} ${verdict.detail.slice(0, 120)}`);
  }
  const windowFail = Boolean(result.windowRule && result.contextWindow && result.windowExceededCount > 0);
  writeJson(file, { ...result, firstVerdict: result.firstVerdict || { pass: result.pass, score: result.score, detail: result.detail }, pass: verdict.pass && !result.isolationBreach && !windowFail, verifierPass: verdict.pass, score: verdict.score, detail: verdict.detail });
}
