// Runs a whole eval: every selected task, every repetition, every agent, one cell at a time.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCell } from "./cellService.mjs";
import { waitForFreeMemory, waitForIdleServer } from "./serverCheck.mjs";
import { loadAllTasks, selectTasks } from "../repositories/taskRepository.mjs";
import { cellDir, cellFinished, writeRunMeta, runDir } from "../repositories/runRepository.mjs";
import { readJson } from "../utils/files.mjs";
import { acquireRunLock } from "../repositories/runLock.mjs";
import { DEFAULT_MODEL, DEFAULT_SAMPLING, IS_ANTHROPIC, hooksOn } from "../utils/config.mjs";
import * as umbraAdapter from "../../agents/umbra.mjs";
import * as piAdapter from "../../agents/pi.mjs";
import * as claudeCodeAdapter from "../../agents/claudecode.mjs";
import { frozenTaskDir, memoryArm, frozenId } from "./memoryCell.mjs";
import { PLAN_ARM, checkPlanArm } from "./planArm.mjs";

const ADAPTERS = { umbra: umbraAdapter, pi: piAdapter, claudecode: claudeCodeAdapter };

/**
 * Returns the adapter modules for the agent names given on the command line.
 * @param names - agent names such as ["umbra", "pi"]
 */
export function adaptersFor(names) {
  return names.map((agentName) => {
    if (!ADAPTERS[agentName]) throw new Error(`unknown agent ${agentName}; known: ${Object.keys(ADAPTERS).join(", ")}`);
    return ADAPTERS[agentName];
  });
}

/**
 * Reads the installed versions of the agents a run uses for run.json. Claude Code is read only
 * when the run uses it, because starting it costs a second or two.
 * @param names - the agent names of the run
 */
function agentVersions(names = ["umbra", "pi"]) {
  const read = (command, args) => (spawnSync(command, args, { encoding: "utf8", windowsHide: true }).stdout || "").trim();
  const versions = { umbra: read(umbraAdapter.UMBRA_BIN, ["--version"]), pi: read(process.execPath, [process.env.PI_CLI_JS || "C:/nvm4w/nodejs/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js", "--version"]), node: process.version };
  if (names.includes("claudecode")) versions.claudecode = read(claudeCodeAdapter.CLAUDE_BIN, ["--version"]);
  return versions;
}

/**
 * Describes the Umbra build under test: the binary, the git commit of the checkout these evals
 * live in with a flag when its Rust sources have uncommitted changes, and the arm settings.
 */
function umbraBuild() {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const git = (args) => (spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", windowsHide: true }).stdout || "").trim();
  return { bin: umbraAdapter.UMBRA_BIN, commit: git(["rev-parse", "--short", "HEAD"]), dirty: git(["status", "--porcelain", "--", "src", "Cargo.toml", "Cargo.lock"]) !== "", settings: umbraAdapter.armSettings(), providerSettings: umbraAdapter.armProviderSettings(), memoryArm: memoryArm(), frozen: frozenId() };
}

/**
 * Refuses to resume a run when an agent's installed version differs from the version the run
 * started with, so one run never mixes two builds of an agent.
 * @param runId - the run id
 * @param versions - the versions installed now
 */
function checkVersionsUnchanged(runId, versions) {
  const previous = readJson(path.join(runDir(runId), "run.json"), {}).versions;
  if (!previous) return;
  const changed = ["umbra", "pi", "claudecode"].filter((agent) => previous[agent] && previous[agent] !== versions[agent]);
  if (changed.length) throw new Error(`run ${runId} started with ${changed.map((a) => `${a} "${previous[a]}"`).join(", ")} but now finds ${changed.map((a) => `"${versions[a]}"`).join(", ")}; use a new --run-id or set UMBRA_BIN / PI_CLI_JS to the original build`);
}

/**
 * Runs one cell, unless it already has a result, and reports it on the console. A runner
 * error is written to error.txt and the cell is left without result.json, so a resumed run
 * tries it again.
 * Before each cell it checks that the agent's installed version is the one the run started with.
 * A cell whose agent process did not start is tried again a minute later, up to START_RETRIES times.
 * @param ctx - { task, adapter, runId, rep, sampling, model, versions }
 */
async function runOrSkipCell(ctx) {
  for (let attempt = 1; attempt <= START_RETRIES; attempt += 1) {
    const outcome = await runCellOnce(ctx);
    if (outcome !== START_FAILED) return outcome;
    console.log(`  the agent did not start (attempt ${attempt} of ${START_RETRIES}); waiting 60 s and trying this cell again`);
    await new Promise((resolve) => setTimeout(resolve, 60000));
  }
  return null;
}

// How many times a cell whose agent process did not start is tried again, a minute apart.
const START_RETRIES = 60;
const START_FAILED = Symbol("start failed");

/**
 * Runs one cell once, unless it already has a result. Returns the result, null for a finished
 * cell or a runner error, or START_FAILED when the agent process did not start.
 * @param ctx - { task, adapter, runId, rep, sampling, model, versions }
 */
async function runCellOnce(ctx) {
  const dir = cellDir(ctx.runId, ctx.task.id, ctx.adapter.name, ctx.rep);
  const label = `${ctx.task.id} / ${ctx.adapter.name} / rep ${ctx.rep}`;
  if (cellFinished(dir)) { console.log(`skip ${label} (finished)`); return null; }
  const now = agentVersions([ctx.adapter.name])[ctx.adapter.name];
  if (now !== ctx.versions[ctx.adapter.name]) throw new Error(`${ctx.adapter.name} changed from "${ctx.versions[ctx.adapter.name]}" to "${now}" during the run; stopping so the run does not mix builds`);
  await waitForFreeMemory();
  if (!IS_ANTHROPIC) await waitForIdleServer(ctx.model);
  console.log(`run  ${label} [${new Date().toISOString()}]`);
  try {
    const result = await runCell({ ...ctx, cellDir: dir });
    console.log(`  => ${result.pass ? "PASS" : "FAIL"} score ${result.score.toFixed(2)} ${(result.wallMs / 1000).toFixed(0)}s ${result.detail.slice(0, 160).replace(/\s+/g, " ")}`);
    return result;
  } catch (error) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "error.txt"), String(error.stack || error));
    console.log(`  => RUNNER ERROR ${error.message}`);
    if (error.wrongModel) throw error;
    return error.startFailure ? START_FAILED : null;
  }
}

/**
 * Returns the lock file a run takes. A run on the Anthropic API (task-3017) does not use the local
 * model, so it takes a lock of its own and can run beside a local model eval.
 */
function lockFileFor() {
  if (process.env.EVAL_LOCK_FILE || !IS_ANTHROPIC) return undefined;
  return path.join(os.homedir(), ".umbra-evals-runner-anthropic.lock");
}

/**
 * Runs the cells in order, `parallel` at a time. On the local server parallel is always 1,
 * because the server has one slot. On the Anthropic API several cells can run at once.
 * @param jobs - functions that each run one cell
 * @param parallel - how many run at once
 */
async function runJobs(jobs, parallel) {
  let next = 0;
  const worker = async () => { while (next < jobs.length) { const job = jobs[next]; next += 1; await job(); } };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
}

/**
 * Runs the eval. On the local server cells run strictly one after another, agents interleaved per
 * task. On the Anthropic API `parallel` cells run at once. Takes the machine wide runner lock
 * first, so a second eval run started at the same time stops with an error.
 * @param options - { agents: string[], reps: number, taskIds: string[]|null, category: string|null, runId: string, parallel?: number }
 */
export async function runEval(options) {
  checkPlanArm();
  acquireRunLock(options.runId, lockFileFor());
  const adapters = adaptersFor(options.agents);
  const tasks = selectTasks(loadAllTasks(), { taskIds: options.taskIds, category: options.category });
  const model = DEFAULT_MODEL;
  const sampling = DEFAULT_SAMPLING;
  const versions = agentVersions(options.agents);
  const parallel = IS_ANTHROPIC ? Math.max(1, Number(options.parallel || 1)) : 1;
  checkVersionsUnchanged(options.runId, versions);
  writeRunMeta(options.runId, { runId: options.runId, agents: options.agents, reps: options.reps, tasks: tasks.map((t) => t.id), model, sampling, upstream: IS_ANTHROPIC ? "anthropic" : "local", parallel, versions, hooks: hooksOn() ? "on" : "off", planArm: PLAN_ARM || null, ...(options.agents.includes("claudecode") && process.env.EVAL_CLAUDE_NO_AGENT === "1" ? { claudeCodeArm: "no-agent-tool" } : {}), ...(options.agents.includes("umbra") ? { umbraBuild: umbraBuild() } : {}), lastStartedAt: new Date().toISOString() });
  console.log(`run ${options.runId}: ${tasks.length} tasks x ${adapters.length} agents x ${options.reps} reps`);
  if (!IS_ANTHROPIC) {
    const ping = await waitForIdleServer(model);
    console.log(`server idle (tiny request ${ping.ms} ms)`);
  }
  const jobs = [];
  const allTasks = loadAllTasks();
  for (const task of tasks) {
    for (let rep = 1; rep <= options.reps; rep += 1) {
      for (const adapter of adapters) jobs.push(() => runOrSkipCell({ task, adapter, runId: options.runId, rep, sampling, model, versions, allTasks }));
    }
  }
  await runJobs(jobs, parallel);
  writeRunMeta(options.runId, { lastFinishedAt: new Date().toISOString() });
}

/**
 * Runs the setup phases of every selected memory scenario once, with memory off, and keeps each
 * scenario's home, workspace and phase results under the freeze id (task-2987). A scenario that
 * already has a frozen history is skipped, so a freeze can be resumed.
 * @param options - { taskIds, category, freezeId, seeds }
 */
export async function freezeHistories(options) {
  acquireRunLock(`freeze-${options.freezeId}`, lockFileFor());
  const tasks = selectTasks(loadAllTasks(), { taskIds: options.taskIds, category: options.category || "memory" }).filter((t) => t.category === "memory");
  const versions = agentVersions(["umbra"]);
  console.log(`freeze ${options.freezeId}: ${tasks.length} scenarios`);
  await waitForIdleServer(DEFAULT_MODEL);
  for (const task of tasks) {
    const dir = frozenTaskDir(options.freezeId, task.id);
    if (fs.existsSync(path.join(dir, "phases.json"))) { console.log(`skip ${task.id} (frozen)`); continue; }
    await waitForFreeMemory();
    await waitForIdleServer(DEFAULT_MODEL);
    console.log(`freeze ${task.id} [${new Date().toISOString()}]`);
    try {
      const outcome = await runCell({ task, adapter: umbraAdapter, runId: `freeze-${options.freezeId}`, rep: 1, sampling: DEFAULT_SAMPLING, model: DEFAULT_MODEL, versions, cellDir: dir, freeze: true });
      console.log(`  => ${outcome.detail} ${(outcome.wallMs / 1000).toFixed(0)}s`);
    } catch (error) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "error.txt"), String(error.stack || error));
      console.log(`  => FREEZE ERROR ${error.message}`);
    }
  }
}
