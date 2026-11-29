// E14, first outside check (task-2987, TDD section 8.8): retrieval recall of Umbra's memory search
// on a stratified subset of LongMemEval-S (the cleaned release, MIT license), against the dataset's
// own evidence labels. No model and no judge: a question is found at k when a window from one of its
// answer sessions is in the top k items. It tests the store and the search apart from Umbra's loop.
//
//   node evals/run.mjs longmemeval [--questions 100] [--k 10] [--run-id name]
//
// The dataset is downloaded at run time to EVAL_DATA_DIR (default _agent_output/task-2987/data) and
// is never committed. The memory settings come from UMBRA_EVAL_CONFIG.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { writeJson, removeCreatedTree } from "../utils/files.mjs";
import { runDir } from "../repositories/runRepository.mjs";
import { EVALS_DIR } from "../repositories/taskRepository.mjs";
import * as umbraAdapter from "../../agents/umbra.mjs";

const DATA_URL = "https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json";
const DATA_DIR = process.env.EVAL_DATA_DIR || path.join(EVALS_DIR, "..", "_agent_output", "task-2987", "data");

/** Downloads the dataset once and returns its questions. */
function loadDataset() {
  const file = path.join(DATA_DIR, "longmemeval_s_cleaned.json");
  if (!fs.existsSync(file)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const got = spawnSync("curl", ["-sSL", "-o", file, DATA_URL], { stdio: "inherit" });
    if (got.status !== 0) throw new Error(`download of ${DATA_URL} failed`);
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/**
 * A stratified subset: the same share of each question type as the whole set, picked in a fixed
 * order so every run reads the same questions. Abstention questions (ids ending in _abs) have no
 * evidence session and are left out.
 * @param questions - every question
 * @param n - how many to take
 */
function stratified(questions, n) {
  const usable = questions.filter((q) => !String(q.question_id).endsWith("_abs") && (q.answer_session_ids || []).length);
  const byType = new Map();
  for (const q of usable) { if (!byType.has(q.question_type)) byType.set(q.question_type, []); byType.get(q.question_type).push(q); }
  const out = [];
  for (const list of byType.values()) {
    const take = Math.max(1, Math.round((list.length / usable.length) * n));
    const step = list.length / take;
    for (let i = 0; i < take && out.length < n * 1.1; i += 1) out.push(list[Math.floor(i * step)]);
  }
  return out.slice(0, n);
}

/**
 * Writes a question's haystack as Umbra sessions in a scratch home: one journal per session, the
 * user turns marked as the person's words, every session in one project.
 * @param q - the question
 * @param home - the scratch home
 * @param cwd - the project folder
 */
function writeHaystack(q, home, cwd) {
  const trajectories = path.join(home, ".umbra", "trajectories");
  fs.mkdirSync(trajectories, { recursive: true });
  q.haystack_sessions.forEach((turns, i) => {
    const id = q.haystack_session_ids[i];
    const journal = path.join(trajectories, `${id}.traj.journal.jsonl`);
    const lines = [JSON.stringify({ t: "start", format: "umbra-journal-2", umbra_version: "longmemeval", config: {} })];
    for (const turn of turns) {
      const m = turn.role === "user" ? { role: "user", content: turn.content, extra: { user_text: turn.content } } : { role: "assistant", content: turn.content };
      lines.push(JSON.stringify({ t: "msg", m }));
    }
    fs.writeFileSync(journal, lines.join("\n") + "\n");
    const started = Date.parse(String(q.haystack_dates?.[i] || "2023/01/01").replace(/ \(\w+\)/, "").replace(/\//g, "-")) / 1000 || 1672531200;
    writeJson(path.join(home, ".umbra", "sessions", `${id}.json`), { id, journal, trajectory: journal.replace(".journal.jsonl", ".json"), cwd, title: "", started_at: started, updated_at: started });
  });
}

/**
 * Runs Umbra's search for one question and returns the rank of the first item from an answer session.
 * @param q - the question
 * @param k - how many items to read
 */
function scoreQuestion(q, k) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "umbra-lme-"));
  const cwd = path.join(home, "project");
  writeHaystack(q, home, cwd);
  const env = { ...process.env, UMBRA_HOME_OVERRIDE: home };
  umbraAdapter.writeHomeConfig({ homeDir: home, model: "none", proxyBaseUrl: "http://127.0.0.1:9", contextWindow: null, memoryLines: ["memory.enabled = true"] });
  const indexed = spawnSync(umbraAdapter.UMBRA_BIN, ["memory", "--cwd", cwd, "reindex"], { encoding: "utf8", env, windowsHide: true });
  const searched = spawnSync(umbraAdapter.UMBRA_BIN, ["memory", "--cwd", cwd, "--json", "search", "--limit", String(k), "--min-confidence", "0", q.question], { encoding: "utf8", env, windowsHide: true });
  removeCreatedTree(home);
  let items = [];
  try { items = JSON.parse(searched.stdout).items || []; } catch { /* scored as not found */ }
  const answers = new Set(q.answer_session_ids);
  const rank = items.findIndex((item) => answers.has(item.session_id)) + 1;
  return { id: q.question_id, type: q.question_type, rank, items: items.length, indexError: indexed.status === 0 ? null : (indexed.stderr || "").slice(0, 200) };
}

/**
 * Runs the check and writes longmemeval.json and longmemeval.md into the run folder.
 * @param options - { questions, k, runId }
 */
export function runLongMemEval(options) {
  const subset = stratified(loadDataset(), options.questions);
  const rows = [];
  for (const q of subset) {
    const row = scoreQuestion(q, options.k);
    rows.push(row);
    console.log(`${row.id.padEnd(14)} ${row.type.padEnd(28)} rank ${row.rank || "-"}${row.indexError ? ` ERROR ${row.indexError}` : ""}`);
  }
  const at = (k) => rows.filter((r) => r.rank > 0 && r.rank <= k).length / rows.length;
  const types = [...new Set(rows.map((r) => r.type))];
  const summary = { n: rows.length, recall1: at(1), recall5: at(5), recall10: at(10), byType: Object.fromEntries(types.map((t) => { const list = rows.filter((r) => r.type === t); return [t, { n: list.length, recall10: list.filter((r) => r.rank > 0 && r.rank <= 10).length / list.length }]; })) };
  const dir = runDir(options.runId);
  writeJson(path.join(dir, "longmemeval.json"), { options, settings: umbraAdapter.armSettings(), source: DATA_URL, summary, rows });
  const lines = [`# LongMemEval-S retrieval ${options.runId}`, "", `${rows.length} questions, settings ${umbraAdapter.armSettings().join("; ") || "defaults"}`, "", `recall@1 ${summary.recall1.toFixed(3)}, recall@5 ${summary.recall5.toFixed(3)}, recall@10 ${summary.recall10.toFixed(3)}`, "", "| type | n | recall@10 |", "|---|---|---|", ...types.map((t) => `| ${t} | ${summary.byType[t].n} | ${summary.byType[t].recall10.toFixed(3)} |`)];
  fs.writeFileSync(path.join(dir, "longmemeval.md"), lines.join("\n") + "\n");
  console.log(lines.join("\n"));
}
