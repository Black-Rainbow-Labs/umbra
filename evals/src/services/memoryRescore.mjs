// Scores the finished cells of a memory run again with the scenarios' current checks (task-2987).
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
 * Scores every finished memory cell of a run again and prints the cells whose verdict changed.
 * @param runId - the run id
 */
export async function rescoreRun(runId) {
  const tasks = new Map(loadAllTasks().filter((t) => t.category === "memory").map((t) => [t.id, t]));
  const root = path.join(runDir(runId), "cells");
  let changed = 0;
  let total = 0;
  for (const taskId of fs.readdirSync(root)) {
    const task = tasks.get(taskId);
    if (!task) continue;
    for (const rep of fs.readdirSync(path.join(root, taskId, "umbra"))) {
      const dir = path.join(root, taskId, "umbra", rep);
      const file = path.join(dir, "result.json");
      if (!fs.existsSync(file)) continue;
      const result = readJson(file);
      const verdict = await runVerifier(task, path.join(dir, "workspace"), { task, agent: "umbra", phases: result.phases, requests: readJsonl(path.join(dir, "requests.jsonl")), taskDir: task.dir, homeDir: path.join(dir, "home"), umbraBin: umbraAdapter.UMBRA_BIN });
      total += 1;
      if (verdict.pass !== result.verifierPass || verdict.score !== result.score) {
        changed += 1;
        console.log(`${taskId}#${rep}: ${result.pass ? "PASS" : "FAIL"} -> ${verdict.pass ? "PASS" : "FAIL"} ${verdict.detail.slice(0, 120)}`);
      }
      writeJson(file, { ...result, firstVerdict: result.firstVerdict || { pass: result.pass, score: result.score, detail: result.detail }, pass: verdict.pass && !result.isolationBreach, verifierPass: verdict.pass, score: verdict.score, detail: verdict.detail });
    }
  }
  console.log(`rescored ${total} cells of ${runId}, ${changed} changed`);
}
