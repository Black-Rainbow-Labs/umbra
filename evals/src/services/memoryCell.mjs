// The memory category (task-2987): experiment arms, frozen setup histories, unrelated sessions
// added to a cell's store, and the warm store built before the first live phase.
//
// Arms (`UMBRA_EVAL_MEMORY_ARM`):
//   off            memory off in every phase
//   on             memory on with the settings in UMBRA_EVAL_CONFIG (the default)
//   oracle         memory off, and the needed fact pasted into the first user message of each test phase
//   irrelevant     memory on, the scenario's own setup sessions left out, 50 unrelated sessions in the store
//   distractors-N  memory on, the scenario's own history plus N unrelated sessions and the near misses
//
// Frozen history (`UMBRA_EVAL_FROZEN=<freeze id>`): the setup phases of every scenario are run once
// with `node evals/run.mjs freeze`, with memory off, and their home and workspace are saved. A cell
// then restores them and runs only the phases after them.

import fs from "node:fs";
import { UPSTREAM } from "../utils/config.mjs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyTree, readJson, writeJson, removeCreatedTree } from "../utils/files.mjs";
import { RUNS_DIR } from "../repositories/runRepository.mjs";
import { EVALS_DIR, taskPhases } from "../repositories/taskRepository.mjs";
import { WORK_ROOT } from "../utils/config.mjs";

/** The time a test phase runs at, in Unix seconds, so a stored session's age is the same in every arm. */
export const MEMORY_T0 = Date.UTC(2026, 10, 27, 12, 0, 0) / 1000;
/** Where frozen setup histories are kept. */
export const FROZEN_DIR = process.env.EVAL_FROZEN_DIR || path.join(RUNS_DIR, "..", "memory-frozen");
/** Where the stores of unrelated sessions are built, once for each size and index setting. */
export const BASE_STORE_DIR = path.join(RUNS_DIR, "..", "memory-base-stores");
/** The pool of unrelated session journals, copied from earlier eval runs of the 61 task suite. */
export const POOL_DIR = process.env.EVAL_MEMORY_POOL || path.join(EVALS_DIR, "..", "_agent_output", "task-2987", "distractor-pool");
/** The scratch name every memory cell's workspace is made from, so the projects have one path in every cell. */
export const MEMORY_SCRATCH = "memory-scenario-workspace";

/**
 * The workspace every memory cell runs in, the same path `prepareWorkspace` makes from
 * MEMORY_SCRATCH, so the projects stored in frozen histories match a cell's projects.
 */
export function memoryWorkspaceDir() {
  return path.join(WORK_ROOT, `w-${createHash("sha1").update(MEMORY_SCRATCH).digest("hex").slice(0, 12)}`, "workspace");
}

/**
 * The jobrun launcher (agents/jobrun.cs), compiled once with the .NET Framework compiler that
 * ships with Windows. A memory phase runs inside its job object, so a process the agent detached
 * cannot outlive the phase and keep the fixed workspace locked. Returns null off Windows or when
 * it cannot be built.
 */
export function jobrunPath() {
  if (process.platform !== "win32") return null;
  const exe = path.join(BASE_STORE_DIR, "..", "bin", "jobrun.exe");
  if (fs.existsSync(exe)) return exe;
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  const csc = path.join(process.env.WINDIR || "C:\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  spawnSync(csc, ["-nologo", `-out:${exe}`, path.join(EVALS_DIR, "agents", "jobrun.cs")], { windowsHide: true });
  return fs.existsSync(exe) ? exe : null;
}

/**
 * True for a task of the memory category.
 * @param task - the EvalTask
 */
export function isMemoryTask(task) {
  return task.category === "memory";
}

/**
 * True when a run measures G2 (task-2987): a task of the 61 task suite run with the memory arm's
 * settings, in one fixed workspace, with a store of unrelated sessions from the other half of the
 * suite. Set by UMBRA_EVAL_G2=1.
 * @param task - the EvalTask
 */
export function isG2Task(task) {
  return process.env.UMBRA_EVAL_G2 === "1" && !isMemoryTask(task);
}

/** The scratch name every G2 cell's workspace is made from. */
export const G2_SCRATCH = "memory-g2-workspace";

/** The arm of this run. */
export function memoryArm() {
  return process.env.UMBRA_EVAL_MEMORY_ARM || "on";
}

/** The freeze id the run restores setup histories from, or null to run every phase live. */
export function frozenId() {
  return process.env.UMBRA_EVAL_FROZEN || null;
}

/**
 * The config lines an arm adds to the cell's Umbra config.
 * @param arm - the arm
 */
export function armConfigLines(arm) {
  return [`memory.enabled = ${arm === "off" || arm === "oracle" ? "false" : "true"}`];
}

/**
 * The number of unrelated sessions an arm puts in the store.
 * @param arm - the arm
 */
export function distractorCount(arm) {
  if (arm === "irrelevant") return 50;
  const match = /^distractors-(\d+)$/.exec(arm);
  return match ? Number(match[1]) : 0;
}

/**
 * The Unix time a phase runs at: its `daysAgo` before MEMORY_T0, a minute apart per phase so
 * sessions on one day keep their order.
 * @param phase - the TaskPhase
 * @param index - the phase index
 */
export function phaseClock(phase, index) {
  return MEMORY_T0 - (phase.daysAgo || 0) * 86400 + index * 60 - 3600;
}

/**
 * The number of leading phases marked `setup`, which a freeze runs once.
 * @param task - the EvalTask
 */
export function frozenPhaseCount(task) {
  const phases = taskPhases(task);
  let count = 0;
  while (count < phases.length && phases[count].setup) count += 1;
  return count;
}

/**
 * The prompt of a phase in an arm: in the oracle arm a test phase starts with the needed fact.
 * @param task - the EvalTask
 * @param phase - the TaskPhase
 * @param arm - the arm
 */
export function armPrompt(task, phase, arm) {
  if (arm === "oracle" && phase.test && !phase.noOracle && task.oracle) return `${task.oracle}\n\n${phase.prompt}`;
  return phase.prompt;
}

/**
 * Applies a phase's `before` steps to the workspace: moves, writes and removals, and captures of
 * files whose text the verifier needs after a later phase removes them.
 * @param phase - the TaskPhase
 * @param workspaceDir - the cell's workspace
 */
export function applyBefore(phase, workspaceDir) {
  const captured = {};
  for (const step of phase.before || []) {
    const at = (rel) => path.join(workspaceDir, rel);
    if (step.capture) captured[step.capture] = fs.existsSync(at(step.capture)) ? fs.readFileSync(at(step.capture), "utf8") : null;
    if (step.move) {
      const [from, to] = step.move;
      if (fs.existsSync(at(from))) { fs.mkdirSync(path.dirname(at(to)), { recursive: true }); fs.renameSync(at(from), at(to)); }
    }
    if (step.write) { fs.mkdirSync(path.dirname(at(step.write)), { recursive: true }); fs.writeFileSync(at(step.write), step.content || ""); }
    if (step.remove && fs.existsSync(at(step.remove))) fs.rmSync(at(step.remove), { force: true });
  }
  return captured;
}

/**
 * The folder of one scenario's frozen setup history.
 * @param id - the freeze id
 * @param taskId - the scenario id
 */
export function frozenTaskDir(id, taskId) {
  return path.join(FROZEN_DIR, id, taskId);
}

/**
 * Saves a cell's setup history after its setup phases ran: the workspace and the phase results.
 * The home is already in the frozen folder, because the freeze ran the cell there.
 * @param dir - the frozen scenario folder
 * @param workspaceDir - the workspace after the setup phases
 * @param phases - the setup phase results
 */
export function saveFrozen(dir, workspaceDir, phases) {
  removeCreatedTree(path.join(dir, "workspace"));
  copyTree(workspaceDir, path.join(dir, "workspace"));
  writeJson(path.join(dir, "phases.json"), phases);
}

/**
 * Restores a frozen setup history into a cell: the workspace, the home's sessions and journals
 * with their paths moved to the cell's home, and the phase results. Returns the phase results, or
 * null when the scenario has no frozen history.
 * @param input - { freezeId, task, workspaceDir, homeDir, arm }
 */
export function restoreFrozen(input) {
  const dir = frozenTaskDir(input.freezeId, input.task.id);
  if (!fs.existsSync(path.join(dir, "phases.json"))) return null;
  if (!input.sessionsOnly) {
    removeCreatedTree(input.workspaceDir);
    copyTree(path.join(dir, "workspace"), input.workspaceDir);
  }
  const phases = readJson(path.join(dir, "phases.json"));
  if (input.arm !== "irrelevant") copySessions(path.join(dir, "home"), input.homeDir, null);
  return phases;
}

/**
 * Copies the sessions of one Umbra home into another: each session's index entry, with its
 * journal and trajectory paths moved to the new home and, when given, its working folder replaced.
 * @param fromHome - the home the sessions are in
 * @param toHome - the cell's home
 * @param cwd - the working folder to give every copied session, or null to keep each one's own
 */
export function copySessions(fromHome, toHome, cwd) {
  const from = path.join(fromHome, ".umbra");
  const to = path.join(toHome, ".umbra");
  if (!fs.existsSync(path.join(from, "sessions"))) return 0;
  copyTree(path.join(from, "trajectories"), path.join(to, "trajectories"));
  let count = 0;
  for (const name of fs.readdirSync(path.join(from, "sessions")).filter((n) => n.endsWith(".json"))) {
    const entry = readJson(path.join(from, "sessions", name));
    const move = (p) => (p ? path.join(to, "trajectories", path.basename(p)) : p);
    writeJson(path.join(to, "sessions", name), { ...entry, journal: move(entry.journal), trajectory: move(entry.trajectory), cwd: cwd || entry.cwd });
    count += 1;
  }
  return count;
}

/**
 * Sets a session index entry's start time to the phase's clock, so the session is filed under
 * the day the scenario says it happened.
 * @param homeDir - the cell's home
 * @param sessionRef - the session id
 * @param seconds - the Unix time
 */
export function setSessionClock(homeDir, sessionRef, seconds) {
  const file = path.join(homeDir, ".umbra", "sessions", `${sessionRef}.json`);
  if (!sessionRef || !fs.existsSync(file)) return;
  const entry = readJson(file);
  writeJson(file, { ...entry, started_at: seconds });
}

/**
 * The working folders unrelated sessions are filed under: half in the scenario's own project,
 * the rest spread over ten other projects.
 * @param workspaceDir - the cell's workspace
 * @param index - the session's number
 */
function distractorCwd(workspaceDir, index, projectDir) {
  if (index % 2 === 0) return projectDir || path.join(workspaceDir, "app");
  return path.join(path.dirname(path.dirname(workspaceDir)), "w-memory-other", `proj-${index % 10}`);
}

/**
 * The memory settings that change what is stored, so stores built with different index settings
 * are kept apart.
 * @param lines - the arm's config lines
 */
function indexKey(lines) {
  const keys = ["vectors", "index_tool_results", "unit", "window_tokens", "index_summaries", "fusion", "vector_weight", "rerank_depth", "global_hints"];
  const relevant = lines.filter((l) => keys.some((k) => l.startsWith(`memory.${k}`))).sort();
  // "table2": the search table has no vector column when vectors are off, so older stores are rebuilt.
  return createHash("sha1").update(["table2", ...relevant].join(";")).digest("hex").slice(0, 8);
}

/**
 * The version of the notes pass a base store with notes was built with. "2" is the prompt that
 * leaves out a task's own requirements and writes search keywords; the first version had none.
 */
const NOTES_VERSION = process.env.UMBRA_EVAL_NOTES_VERSION ?? "2";

/**
 * Builds, once, a store holding `count` unrelated sessions from the pool, and returns its file.
 * @param input - { count, workspaceDir, umbraBin, configLines, writeConfig }
 */
export function baseStore(input) {
  const half = input.half === undefined ? "" : `-half${input.half}`;
  const dir = path.join(BASE_STORE_DIR, `${input.count}${half}-${indexKey(input.configLines)}`);
  if (process.env.UMBRA_EVAL_BASE_NOTES === "1") return baseStoreWithNotes(`${dir}-notes${NOTES_VERSION}`, input);
  const store = path.join(dir, "home", ".umbra", "memory", "memory.rdb");
  if (!fs.existsSync(path.join(dir, "done.json"))) buildBaseStore(dir, input);
  return markBaseExtracted(input.umbraBin, dir, input.workspaceDir, store);
}

/**
 * Writes the unrelated sessions of a base store into its home and indexes them.
 * @param dir - the base store folder
 * @param input - { count, half, workspaceDir, projectDir, umbraBin, configLines, writeConfig }
 */
function buildBaseStore(dir, input) {
  removeCreatedTree(dir);
  const home = path.join(dir, "home");
  const source = input.count <= 50 && input.half === undefined ? path.join(POOL_DIR, "set50") : POOL_DIR;
  const all = readJson(path.join(source, "index.json"));
  const index = (input.half === undefined ? all : all.filter((item) => taskHalf(item.task) !== input.half)).slice(0, input.count);
  if (index.length < input.count) throw new Error(`the pool at ${source} has ${index.length} usable sessions, fewer than ${input.count}`);
  fs.mkdirSync(path.join(home, ".umbra", "trajectories"), { recursive: true });
  index.forEach((item, i) => {
    const id = `pool${String(i).padStart(4, "0")}`;
    const journal = path.join(home, ".umbra", "trajectories", `${id}.traj.journal.jsonl`);
    fs.copyFileSync(path.join(source, item.file), journal);
    const started = MEMORY_T0 - (5 + (i % 60)) * 86400;
    writeJson(path.join(home, ".umbra", "sessions", `${id}.json`), { id, journal, trajectory: journal.replace(".journal.jsonl", ".json"), cwd: distractorCwd(input.workspaceDir, i, input.projectDir), title: item.title, started_at: started, updated_at: started });
  });
  input.writeConfig(home);
  const started = Date.now();
  const outcome = reindex(input.umbraBin, home, input.workspaceDir);
  writeJson(path.join(dir, "done.json"), { count: input.count, seconds: (Date.now() - started) / 1000, output: outcome.stdout, configLines: input.configLines });
}

/**
 * A copy of a base store whose unrelated sessions have had the real notes pass, built once, so a
 * cell's own notes compete with the notes 500 real sessions would have left. The pass calls the
 * model server directly, since no cell proxy is running while a base store is built.
 * @param dir - the folder of the base store with notes
 * @param input - the base store input
 */
function baseStoreWithNotes(dir, input) {
  const store = path.join(dir, "home", ".umbra", "memory", "memory.rdb");
  if (fs.existsSync(path.join(dir, "notes-done.json"))) return store;
  buildBaseStore(dir, input);
  const config = path.join(dir, "home", ".umbra", "config.toml");
  const text = fs.readFileSync(config, "utf8").replace(/^model = .*$/m, `model = "evalproxy/${process.env.EVAL_MODEL_NAME || "ninfer-qwen3.8-27b-coletti-v9"}"`).replace(/^base_url = .*$/m, `base_url = "http://${UPSTREAM.host}:${UPSTREAM.port}/v1"`);
  fs.writeFileSync(config, text.replace(/^\[providers/m, 'memory.extract = "on_close"\n\n[providers'));
  const started = Date.now();
  const outcome = spawnSync(input.umbraBin, ["memory", "--cwd", input.workspaceDir, "extract"], { encoding: "utf8", windowsHide: true, timeout: 6 * 3600 * 1000, env: { ...process.env, UMBRA_HOME_OVERRIDE: path.join(dir, "home"), UMBRA_MEMORY_NOW: String(MEMORY_T0 - 3 * 86400) } });
  if (outcome.status !== 0) throw new Error(`the notes pass over ${dir} failed: ${(outcome.stderr || "").slice(0, 300)}`);
  writeJson(path.join(dir, "notes-done.json"), { seconds: (Date.now() - started) / 1000, output: (outcome.stdout || "").trim().slice(0, 2000) });
  return store;
}

/**
 * Marks every session of a base store as having had its notes pass, once, so a layer 3 cell
 * extracts notes only from its own setup sessions and the near misses.
 * @param umbraBin - the Umbra binary
 * @param dir - the base store folder
 * @param cwd - a working folder
 * @param store - the store file
 */
function markBaseExtracted(umbraBin, dir, cwd, store) {
  const flag = path.join(dir, "extract-marked.json");
  if (fs.existsSync(flag)) return store;
  const outcome = spawnSync(umbraBin, ["memory", "--cwd", cwd, "extract", "--mark-done"], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: path.join(dir, "home") } });
  if (outcome.status === 0) writeJson(flag, { output: (outcome.stdout || "").trim() });
  return store;
}

/**
 * Which half of the 61 task suite a task is in, by FNV-1a of its id. A G2 cell's store holds only
 * sessions of the other half's tasks, so no cell can read an earlier run of its own task.
 * @param taskId - the task id
 */
export function taskHalf(taskId) {
  let hash = 0x811c9dc5;
  for (const ch of Buffer.from(String(taskId), "utf8")) { hash ^= ch; hash = Math.imul(hash, 0x01000193) >>> 0; }
  return (hash >>> 0) % 2;
}

/**
 * Copies a base store into a cell's home.
 * @param store - the base store file
 * @param homeDir - the cell's home
 */
export function copyBaseStore(store, homeDir) {
  const to = path.join(homeDir, ".umbra", "memory");
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(path.dirname(store)).filter((n) => n.startsWith("memory.rdb"))) fs.copyFileSync(path.join(path.dirname(store), name), path.join(to, name));
}

/**
 * Adds the near misses to a cell: the frozen sessions of the other scenarios of the same family,
 * filed under another project.
 * @param input - { freezeId, task, allTasks, homeDir, workspaceDir }
 */
export function addNearMisses(input) {
  const others = input.allTasks.filter((t) => t.family === input.task.family && t.id !== input.task.id);
  const cwd = path.join(path.dirname(path.dirname(input.workspaceDir)), "w-memory-other", "near-miss");
  let count = 0;
  for (const other of others) count += copySessions(path.join(frozenTaskDir(input.freezeId, other.id), "home"), input.homeDir, cwd);
  return count;
}

/**
 * Indexes every session in a home that is not in its store yet, the way a session start does.
 * @param umbraBin - the Umbra binary
 * @param homeDir - the home
 * @param cwd - a working folder for the command
 */
export function reindex(umbraBin, homeDir, cwd) {
  const outcome = spawnSync(umbraBin, ["memory", "--cwd", cwd, "reindex"], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: homeDir, UMBRA_MEMORY_NOW: String(MEMORY_T0) }, timeout: 3600 * 1000 });
  if (outcome.status !== 0) throw new Error(`umbra memory reindex failed: ${outcome.stderr || outcome.stdout}`);
  return outcome;
}

/**
 * Runs the notes pass over the sessions in a cell's store that have not had one, through the cell's
 * proxy (the home config names it), so its requests are recorded with the cell. Returns what Umbra
 * printed. Only the frozen setup sessions are in the store at this point, so the notes are the ones
 * an extract at the end of each setup session would have written.
 * @param umbraBin - the Umbra binary
 * @param homeDir - the cell's home
 * @param cwd - a working folder
 */
export function extractNotes(umbraBin, homeDir, cwd) {
  // Not spawnSync: the extract calls the model through the cell's proxy, which runs in this
  // process, and a blocked event loop would never answer it.
  return new Promise((resolve) => {
    const child = spawn(umbraBin, ["memory", "--cwd", cwd, "extract"], { windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: homeDir, UMBRA_MEMORY_NOW: String(MEMORY_T0 - 86400) } });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), 1800 * 1000);
    child.on("close", () => { clearTimeout(timer); resolve(out.trim().slice(0, 300)); });
  });
}

/**
 * Reads the notes of a cell's store, for the verifier.
 * @param umbraBin - the Umbra binary
 * @param homeDir - the cell's home
 * @param cwd - a working folder
 */
export function storeNotes(umbraBin, homeDir, cwd) {
  if (!fs.existsSync(path.join(homeDir, ".umbra", "memory", "memory.rdb"))) return [];
  const outcome = spawnSync(umbraBin, ["memory", "--cwd", cwd, "--json", "list", "--all"], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_HOME_OVERRIDE: homeDir } });
  try { return JSON.parse(outcome.stdout); } catch { return []; }
}
