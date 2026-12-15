// Runs one cell: one task, one agent, one repetition. Prepares a private workspace, starts the
// proxy, runs every phase, verifies, and writes result.json.

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { startProxy } from "./proxy.mjs";
import { runPhase } from "./phaseService.mjs";
import { taskPhases, importTaskModule } from "../repositories/taskRepository.mjs";
import { writeCellResult } from "../repositories/runRepository.mjs";
import { copyTree, removeCreatedTree, readJsonl, snapshotTree, changedFiles } from "../utils/files.mjs";
import { UPSTREAM, WORK_ROOT, WINDOW_RULE, IS_ANTHROPIC, hooksOn } from "../utils/config.mjs";
import { refuseInstructionLeak, refuseLeakedRequest } from "./instructionLeak.mjs";
import { reachedTaskDefinitions } from "./scorecardCells.mjs";
import * as memory from "./memoryCell.mjs";
import { hookFolderFor } from "../utils/hookFolder.mjs";
import { PLAN_ARM } from "./planArm.mjs";

/**
 * Creates the agent's workspace outside the repository, so the agent cannot find the
 * verifier or the solution by searching upward, and fills it from the task. The folder name is
 * a hash, so the path names neither the task nor the agent. A hooks task's `.hooks/` folder is
 * taken out of the workspace in every arm, so no agent can read what the hooks would say. With
 * hooks on it is copied first to the `hooks` folder next to the workspace, where the hooks run
 * it from. It is not under the system temp
 * folder, because Git Bash shows that folder as /tmp, a path that pi's file tools cannot open.
 * @param task - the EvalTask
 * @param scratchName - a unique name for this cell
 */
export async function prepareWorkspace(task, scratchName) {
  const root = path.join(WORK_ROOT, `w-${createHash("sha1").update(scratchName).digest("hex").slice(0, 12)}`);
  removeCreatedTree(root);
  const workspaceDir = path.join(root, "workspace");
  copyTree(path.join(task.dir, "workspace"), workspaceDir);
  if (task.hooks && hooksOn()) copyTree(path.join(workspaceDir, ".hooks"), hookFolderFor(workspaceDir));
  if (task.hooks) removeCreatedTree(path.join(workspaceDir, ".hooks"));
  const generator = await importTaskModule(task, "generate.mjs");
  if (generator) await generator.generate(workspaceDir, { seed: task.seed ?? 2614 });
  return { root, workspaceDir };
}

/**
 * Runs a task's verifier and turns any exception into a failed result.
 * @param task - the EvalTask
 * @param workspaceDir - the workspace after the agent finished
 * @param runInfo - phase results and request records for the verifier
 */
export async function runVerifier(task, workspaceDir, runInfo) {
  try {
    const verifier = await importTaskModule(task, "verify.mjs");
    const outcome = await verifier.verify(workspaceDir, runInfo);
    const score = Math.max(0, Math.min(1, Number(outcome.score ?? (outcome.pass ? 1 : 0))));
    return { pass: Boolean(outcome.pass), score, detail: String(outcome.detail ?? "") };
  } catch (error) {
    return { pass: false, score: 0, detail: `verifier error: ${error.stack || error.message}` };
  }
}

/**
 * Runs the phases of a task for one agent against one proxy, from `start` (after the restored
 * phases in `earlier`) to `end`. A memory scenario's session is filed under the phase's clock.
 * @param ctx - { task, adapter, cellDir, workspaceDir, sampling, model, proxyBox, start?, end?, earlier? }
 */
async function runAllPhases(ctx) {
  const phases = taskPhases(ctx.task);
  const results = [...(ctx.earlier || [])];
  const snapshots = phases.length > 1 && !memory.isMemoryTask(ctx.task);
  let before = snapshots ? snapshotTree(ctx.workspaceDir) : null;
  for (let index = ctx.start || 0; index < (ctx.end ?? phases.length); index += 1) {
    const phase = phases[index];
    const phaseDir = phases.length === 1 ? ctx.cellDir : path.join(ctx.cellDir, `phase-${index}`);
    const result = await runPhase({ ...ctx, phase, index, phaseDir, earlier: results });
    if (snapshots) { const after = snapshotTree(ctx.workspaceDir); Object.assign(result, { filesChanged: changedFiles(before, after), planPhase: phase.planPhase || null, reply: Boolean(phase.reply || phase.approval) }); before = after; }
    results.push(result);
    if (memory.isMemoryTask(ctx.task)) memory.setSessionClock(path.join(ctx.cellDir, "home"), result.sessionRef, memory.phaseClock(phase, index));
    console.log(`    phase ${index} ${phase.label || ""}: exit ${result.exitCode} ${result.killReason || ""} ${(result.wallMs / 1000).toFixed(1)}s session ${result.sessionRef || "-"}`);
  }
  return results;
}

/**
 * Runs one cell end to end and writes result.json.
 * @param ctx - { task, adapter, runId, rep, cellDir, sampling, model }
 */
export async function runCell(ctx) {
  const { task, adapter, cellDir } = ctx;
  if (!ctx.freeze) removeCreatedTree(cellDir);
  fs.mkdirSync(cellDir, { recursive: true });
  const startedAt = new Date().toISOString();
  const isMemory = memory.isMemoryTask(task);
  const isG2 = memory.isG2Task(task);
  const scratch = await prepareWorkspace(task, isMemory ? memory.MEMORY_SCRATCH : isG2 ? memory.G2_SCRATCH : `${ctx.runId}__${task.id}__${adapter.name}__${ctx.rep}`);
  refuseInstructionLeak(adapter.name, scratch.workspaceDir);
  const requestsPath = path.join(cellDir, "requests.jsonl");
  const proxyBox = { current: null, killer: null };
  const proxy = await startProxy({ upstreamHost: UPSTREAM.host, upstreamPort: UPSTREAM.port, upstreamProtocol: UPSTREAM.protocol, api: UPSTREAM.api, sampling: ctx.sampling, requestsPath, markers: task.markers || [], onChatRequest: (count) => proxyBox.onChat?.(count) });
  proxyBox.proxy = proxy;
  let phases;
  let store = null;
  try {
    const span = isMemory ? await memoryPhaseSpan(ctx, scratch.workspaceDir, proxy) : isG2 ? g2Store(ctx, scratch.workspaceDir, proxy) : {};
    store = span.store || null;
    phases = await runAllPhases({ ...ctx, ...span, workspaceDir: scratch.workspaceDir, proxyBox });
  } finally {
    await proxy.close();
  }
  refuseFailedStart(phases, scratch);
  if (ctx.freeze) return finishFreeze(ctx, scratch, phases);
  const requests = readJsonl(requestsPath);
  refuseWrongModel(requests, ctx.model, scratch);
  refuseRevokedLogin(requests, scratch);
  refuseOtherAgentModel(phases, ctx.model, scratch);
  refuseLeakedRequest(adapter.name, requests, scratch.workspaceDir);
  const homeDir = path.join(cellDir, "home");
  const verdict = await runVerifier(task, scratch.workspaceDir, { task, agent: adapter.name, phases, requests, taskDir: task.dir, homeDir, arm: isMemory ? memory.memoryArm() : null, umbraBin: adapter.UMBRA_BIN });
  const result = buildCellResult({ task, adapter, rep: ctx.rep, phases, requests, verdict, startedAt, isolationBreach: reachedTaskDefinitions(cellDir) });
  if (isMemory || isG2) Object.assign(result, { memoryArm: memory.memoryArm(), frozen: memory.frozenId(), family: task.family || null, cue: task.cue || null, store });
  saveWorkspace(task, scratch, cellDir);
  writeCellResult(cellDir, result);
  return result;
}

/**
 * Decides which phases of a memory scenario run live and prepares the cell for them. A freeze
 * runs only the setup phases. A frozen run restores the setup history, adds the arm's unrelated
 * sessions and builds the store warm before the first live phase.
 * @param ctx - the cell context
 * @param workspaceDir - the cell's workspace
 * @param proxy - the running proxy
 */
async function memoryPhaseSpan(ctx, workspaceDir, proxy) {
  const setupCount = memory.frozenPhaseCount(ctx.task);
  if (ctx.freeze) return { end: setupCount };
  const homeDir = path.join(ctx.cellDir, "home");
  const freezeId = memory.frozenId();
  const arm = memory.memoryArm();
  let earlier = [];
  if (freezeId) {
    earlier = memory.restoreFrozen({ freezeId, task: ctx.task, workspaceDir, homeDir, arm });
    if (!earlier) throw new Error(`no frozen setup history for ${ctx.task.id} in freeze ${freezeId}; run node evals/run.mjs freeze first`);
  }
  const store = memory.armConfigLines(arm)[0].endsWith("true") ? await prepareMemoryStore(ctx, workspaceDir, homeDir, proxy, arm) : null;
  return { start: earlier.length, earlier, store };
}

/**
 * Fills a cell's store before the first live phase: the arm's unrelated sessions, the near misses,
 * and the restored setup sessions, indexed with the arm's settings. Returns what it did and how long
 * it took.
 * @param ctx - the cell context
 * @param workspaceDir - the cell's workspace
 * @param homeDir - the cell's home
 * @param proxy - the running proxy
 * @param arm - the arm
 */
async function prepareMemoryStore(ctx, workspaceDir, homeDir, proxy, arm) {
  const started = Date.now();
  const writeConfig = (home) => ctx.adapter.writeHomeConfig({ homeDir: home, model: ctx.model, proxyBaseUrl: proxy.baseUrl, contextWindow: null, memoryLines: memory.armConfigLines(arm) });
  writeConfig(homeDir);
  const count = memory.distractorCount(arm);
  if (count > 0) memory.copyBaseStore(memory.baseStore({ count, workspaceDir, umbraBin: ctx.adapter.UMBRA_BIN, configLines: ctx.adapter.armSettings(), writeConfig }), homeDir);
  const nearMisses = /^distractors-/.test(arm) && memory.frozenId() ? memory.addNearMisses({ freezeId: memory.frozenId(), task: ctx.task, allTasks: ctx.allTasks || [], homeDir, workspaceDir }) : 0;
  memory.reindex(ctx.adapter.UMBRA_BIN, homeDir, path.join(workspaceDir, "app"));
  const extracted = process.env.UMBRA_EVAL_EXTRACT === "1" ? await memory.extractNotes(ctx.adapter.UMBRA_BIN, homeDir, path.join(workspaceDir, "app")) : null;
  return { distractors: count, nearMisses, buildMs: Date.now() - started, extracted };
}

/**
 * Prepares a G2 cell: with a distractors arm, copies in the store of unrelated sessions taken only
 * from the other half of the suite, filed half under this workspace's project.
 * @param ctx - the cell context
 * @param workspaceDir - the cell's workspace
 * @param proxy - the running proxy
 */
function g2Store(ctx, workspaceDir, proxy) {
  const arm = memory.memoryArm();
  const count = memory.distractorCount(arm);
  if (!count) return {};
  const started = Date.now();
  const homeDir = path.join(ctx.cellDir, "home");
  const writeConfig = (home) => ctx.adapter.writeHomeConfig({ homeDir: home, model: ctx.model, proxyBaseUrl: proxy.baseUrl, contextWindow: null, memoryLines: memory.armConfigLines(arm) });
  writeConfig(homeDir);
  const half = memory.taskHalf(ctx.task.id);
  memory.copyBaseStore(memory.baseStore({ count, half, workspaceDir, projectDir: workspaceDir, umbraBin: ctx.adapter.UMBRA_BIN, configLines: ctx.adapter.armSettings(), writeConfig }), homeDir);
  return { store: { distractors: count, half, buildMs: Date.now() - started } };
}

/**
 * Saves a freeze: the setup history of one scenario, kept in the freeze folder.
 * @param ctx - the cell context
 * @param scratch - { root, workspaceDir }
 * @param phases - the setup phase results
 */
function finishFreeze(ctx, scratch, phases) {
  memory.saveFrozen(ctx.cellDir, scratch.workspaceDir, phases);
  removeCreatedTree(scratch.root);
  return { pass: true, score: 1, detail: `froze ${phases.length} setup phases`, wallMs: phases.reduce((sum, p) => sum + p.wallMs, 0), phases };
}

// Windows exit codes for a process that never started: 0xC0000142 (a DLL failed to initialize,
// seen when the machine is out of memory) and 0xC0000017 (no memory).
const START_FAILURE_CODES = [3221225794, 3221225495];

/**
 * Throws when an agent process failed to start, so the runner records a runner error, writes no
 * result.json, and a resumed run tries the cell again. Removes the scratch copy first.
 * @param phases - the phase results
 * @param scratch - { root, workspaceDir }
 */
function refuseFailedStart(phases, scratch) {
  const failed = phases.find((p) => START_FAILURE_CODES.includes(p.exitCode));
  if (!failed) return;
  removeCreatedTree(scratch.root);
  throw Object.assign(new Error(`the agent process did not start (exit ${failed.exitCode}); no result is written, and the runner tries this cell again`), { startFailure: true });
}

/**
 * Throws when an agent reports usage of a model other than the run's, as Claude Code does when an
 * `Agent` call names another model, so the runner records a runner error, writes no result.json,
 * and a resumed run tries the cell again. Removes the scratch copy first.
 * @param phases - the phase results
 * @param model - the model id of the run
 * @param scratch - { root, workspaceDir }
 */
function refuseOtherAgentModel(phases, model, scratch) {
  const other = phases.flatMap((p) => p.agentModels || []).find((m) => model && m !== model);
  if (!other) return;
  removeCreatedTree(scratch.root);
  throw Object.assign(new Error(`the agent used model ${other}, not ${model}; no result is written, and the runner tries this cell again`), { wrongModel: true });
}

/**
 * Refuses a local cell that a model other than the one the run asked for answered. A gateway can
 * serve another model under the same port, so the name in each response is checked. No result is
 * written, and a resumed run tries the cell again.
 * @param requests - the cell's request records
 * @param model - the model the run asked for
 * @param scratch - { root, workspaceDir }
 */
function refuseWrongModel(requests, model, scratch) {
  if (UPSTREAM.api !== "openai" || !model) return;
  const other = requests.find((r) => r.model && r.model !== model);
  if (!other) return;
  removeCreatedTree(scratch.root);
  throw Object.assign(new Error(`the server answered with model ${other.model}, not ${model}; no result is written, and the runner tries this cell again`), { wrongModel: true });
}

/**
 * Throws when the Anthropic API refused a request of the cell with HTTP 401, so the runner records a
 * runner error, writes no result.json, and a resumed run tries the cell again. Claude Code revokes
 * the old access token when it refreshes its login, and a cell that started with that token then
 * ends at its next request through no fault of the agent. Removes the scratch copy first.
 * @param requests - the cell's request records
 * @param scratch - { root, workspaceDir }
 */
function refuseRevokedLogin(requests, scratch) {
  if (!IS_ANTHROPIC) return;
  const refused = requests.find((r) => r.status === 401);
  if (!refused) return;
  removeCreatedTree(scratch.root);
  throw Object.assign(new Error(`the Anthropic API answered HTTP 401 at ${refused.startedAt}, the login was refreshed during the cell; no result is written, and the runner tries this cell again`), { revokedLogin: true });
}

/**
 * Removes the generated large fixtures, copies the workspace into the cell folder, and removes
 * the scratch copy the runner created.
 * @param task - the EvalTask
 * @param scratch - { root, workspaceDir }
 * @param cellDir - the cell folder
 */
function saveWorkspace(task, scratch, cellDir) {
  for (const relative of task.largeFixtures || []) removeCreatedTree(path.join(scratch.workspaceDir, relative));
  try { copyTree(scratch.workspaceDir, path.join(cellDir, "workspace")); } catch (error) { console.log(`    could not copy workspace: ${error.message}`); }
  removeCreatedTree(scratch.root);
}

/**
 * Returns the plan mode fields of a cell (task-3158): the planning arm, how many workspace files
 * changed before the scripted reply or the approval was sent (null when the task has neither),
 * and how many commands Umbra's plan guard refused.
 * @param phases - the phase results
 */
function planFields(phases) {
  const replyIndex = phases.findIndex((p) => p.reply);
  const before = replyIndex > 0 ? phases.slice(0, replyIndex) : null;
  const changed = before ? new Set(before.flatMap((p) => p.filesChanged || [])) : null;
  return { planArm: PLAN_ARM || null, filesChangedBeforeReply: changed ? changed.size : null, filesChangedBeforeReplyList: changed ? [...changed].slice(0, 40) : null, planGuardRefusals: Math.max(0, ...phases.map((p) => p.planGuardRefusals || 0)) };
}

/**
 * Adds one numeric field over the phase results.
 * @param phases - the phase results
 * @param field - the field name
 */
function sumOf(phases, field) {
  return phases.reduce((sum, p) => sum + (p[field] || 0), 0);
}

/**
 * Combines the verifier verdict, phase results and request records into result.json. A task
 * with a context window fails when any request went over that window, unless the window rule is
 * off (`WINDOW_RULE`).
 * @param input - { task, adapter, rep, phases, requests, verdict, startedAt }
 */
function buildCellResult(input) {
  const { task, adapter, phases, requests, verdict } = input;
  const windowExceededCount = requests.filter((r) => r.windowExceeded).length;
  const usesWindow = Boolean(task.contextWindow || taskPhases(task).some((p) => p.contextWindow));
  const pass = verdict.pass && !(WINDOW_RULE && usesWindow && windowExceededCount > 0) && !input.isolationBreach;
  return {
    taskId: task.id, category: task.category, scenario: task.scenario || null, agent: adapter.name, rep: input.rep,
    pass, score: verdict.score, verifierPass: verdict.pass, detail: verdict.detail,
    windowExceededCount, windowRule: WINDOW_RULE, contextWindow: task.contextWindow || null, isolationBreach: Boolean(input.isolationBreach),
    wallMs: phases.reduce((sum, p) => sum + p.wallMs, 0),
    timedOut: phases.some((p) => p.killReason === "timeout"), stepLimitHit: phases.some((p) => p.killReason === "step-limit" || p.agentExitStatus === "LimitsExceeded"),
    exitCodes: phases.map((p) => p.exitCode), nonzeroExit: phases.some((p) => p.killReason !== "planned-interrupt" && p.exitCode !== 0),
    malformedToolCalls: phases.reduce((sum, p) => sum + (p.malformedToolCalls || 0), 0),
    agentCompactions: phases.reduce((sum, p) => sum + (p.compactions || 0), 0),
    hooksOn: hooksOn(), group: task.group || null,
    ...(hooksOn() && task.hooks ? { hookRuns: sumOf(phases, "hookRuns"), hookFailures: sumOf(phases, "hookFailures"), hookBlocks: sumOf(phases, "hookBlocks") } : {}),
    agentVersion: phases.find((p) => p.agentVersion)?.agentVersion || null,
    ...planFields(phases),
    phases, startedAt: input.startedAt, finishedAt: new Date().toISOString(),
  };
}
