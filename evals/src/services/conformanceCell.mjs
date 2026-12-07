// Runs one conformance cell: one scenario on one agent. It makes a fresh workspace and home, starts a
// scripted model server, launches the agent through its adapter (once per phase), and runs the
// scenario's checks on what was left behind.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startScriptedModel, readRequests } from "./scriptedModel.mjs";
import { readJsonl } from "../utils/files.mjs";
import { translateScript } from "../../hooks/conformance/lib/toolNames.mjs";
import { evaluateChecks } from "../../hooks/conformance/lib/checks.mjs";
import { runCellProcess } from "../../hooks/adapters/drivers.mjs";

const CELL_TIMEOUT_MS = Number(process.env.CONFORMANCE_TIMEOUT_MS || 120000);
const LATE_HOOK_TOKEN = "@add_late_hook";

/**
 * Creates the workspace from nothing, removing one an earlier run left: the scenario's inline files and its `workspace/` folder.
 * @param scenario - the scenario
 * @param workspace - the workspace folder to create
 */
function writeWorkspace(scenario, workspace) {
  fs.rmSync(workspace, { recursive: true, force: true });
  fs.mkdirSync(workspace, { recursive: true });
  const source = path.join(scenario.dir, "workspace");
  if (fs.existsSync(source)) fs.cpSync(source, workspace, { recursive: true });
  const files = scenario.files || { "a.txt": "one\n" };
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(workspace, name)), { recursive: true });
    fs.writeFileSync(path.join(workspace, name), text);
  }
}

/**
 * Replaces the token that stands for "add the hook that is defined later" in the script's bash
 * commands with the command that does it for this agent.
 * @param script - the neutral script
 * @param adapter - the agent adapter
 * @param cell - the cell
 */
function resolveLateHook(script, adapter, cell) {
  const late = (cell.scenario.hooks || []).find((hook) => hook.deferred);
  if (!late) return script;
  const command = adapter.writeLateHookScript(cell, late);
  return script.map((reply) => ({ ...reply, tool_calls: reply.tool_calls?.map((call) => (call.command === LATE_HOOK_TOKEN ? { ...call, command } : call)) }));
}

/**
 * The folder workspaces are made in. It is outside every git checkout, so each agent finds the
 * workspace itself as the project, the way it would for a person's project. `CONFORMANCE_WORK_DIR`
 * overrides it.
 */
function workRoot() {
  return process.env.CONFORMANCE_WORK_DIR || path.join(os.tmpdir(), "umbra-conformance");
}

/**
 * Builds the cell object the adapters read.
 * @param scenario - the scenario
 * @param agent - the agent name
 * @param dir - the cell folder
 */
function makeCell(scenario, agent, dir) {
  const workspace = path.join(workRoot(), `${path.basename(path.dirname(path.dirname(dir)))}__${path.basename(path.dirname(dir))}__${path.basename(dir)}`, scenario.workspaceDirName || "ws");
  return { scenario, agent, dir, workspace, home: path.join(dir, "home"), hookLog: path.join(dir, "hook-log.jsonl"), stateDir: path.join(dir, "hook-state"), requestsPath: path.join(dir, "requests.jsonl"), prompt: scenario.prompt || "Run the scripted task.", phase: 1 };
}

/**
 * Lists the phases of a scenario: one by default, or the ones the scenario names, each of which may
 * replace the hooks and ask for the project's hooks to be approved first.
 * @param scenario - the scenario
 */
function phasesOf(scenario) {
  return scenario.phases && scenario.phases.length ? scenario.phases : [{}];
}

/**
 * Runs one phase: prepares the agent's setup, optionally approves project hooks, launches, and
 * returns what the process did.
 * @param adapter - the agent adapter
 * @param cell - the cell
 * @param phase - { hooks?, approve? }
 * @param index - the 1 based phase number
 */
async function runPhase(adapter, cell, phase, index) {
  cell.phase = index;
  cell.server.state.cursor = 0;
  cell.scenario = { ...cell.baseScenario, hooks: phase.hooks || cell.baseScenario.hooks };
  const spec = adapter.prepare(cell);
  if (phase.approve && adapter.approveProjectHooks) cell.approval = adapter.approveProjectHooks(cell);
  const paths = { stdoutPath: path.join(cell.dir, `stdout-${index}.log`), stderrPath: path.join(cell.dir, `stderr-${index}.log`) };
  fs.writeFileSync(path.join(cell.dir, `launch-${index}.json`), JSON.stringify({ command: spec.command, args: spec.args, cwd: spec.cwd, driver: spec.driver || "plain" }, null, 2));
  const result = await runCellProcess(spec, paths, CELL_TIMEOUT_MS);
  if (adapter.afterRun) adapter.afterRun(cell);
  return { ...result, ...paths };
}

/**
 * Reads the text of the session record files an adapter lists, up to a size limit.
 * @param adapter - the agent adapter
 * @param cell - the cell
 */
function readRecordText(adapter, cell) {
  return adapter.recordFiles(cell).map((file) => { try { return fs.readFileSync(file, "utf8").slice(0, 2000000); } catch { return ""; } }).join("\n");
}

/**
 * Reads a file as text, or an empty string when it is missing.
 * @param file - the file path
 */
function readText(file) {
  try { return fs.readFileSync(file, "utf8"); } catch { return ""; }
}

/**
 * Runs the checks of a scenario on what the phases left behind.
 * @param adapter - the agent adapter
 * @param cell - the cell
 * @param runs - the phase run results
 */
function checkCell(adapter, cell, runs) {
  const stdout = runs.map((r) => readText(r.stdoutPath)).join("\n");
  const stderr = runs.map((r) => readText(r.stderrPath)).join("\n");
  const ctx = { hookLog: readJsonl(cell.hookLog), requests: readRequests(cell.requestsPath), workspace: cell.workspace, stdout, stderr, recordText: readRecordText(adapter, cell), timedOut: runs.some((r) => r.timedOut) };
  return evaluateChecks(cell.baseScenario.checks, ctx);
}

/**
 * Runs one scenario once on one agent and returns its result: { status, detail, wallMs }. Status is
 * `pass`, `fail`, `cannot_express` or `error` (the harness failed, not the agent).
 * @param scenario - the scenario
 * @param adapter - the agent adapter module
 * @param dir - the cell folder
 */
async function runOnce(scenario, adapter, dir) {
  const reason = adapter.cannotExpress(scenario);
  if (reason) return { status: "cannot_express", detail: reason, wallMs: 0 };
  fs.mkdirSync(dir, { recursive: true });
  const cell = makeCell(scenario, adapter.name, dir);
  cell.baseScenario = scenario;
  writeWorkspace(scenario, cell.workspace);
  const started = Date.now();
  try {
    cell.scenario = scenario;
    cell.server = await startScriptedModel({ script: [], requestsPath: cell.requestsPath });
    cell.server.state.script = translateScript(adapter.name, resolveLateHook(scenario.script || [], adapter, cell), cell.workspace, adapter.FULL_TOKENS, adapter.COMPACT_REPLIES, adapter.COMPACT_SKIP || 0);
    const runs = [];
    const phases = phasesOf(scenario);
    for (let i = 0; i < phases.length; i += 1) runs.push(await runPhase(adapter, cell, phases[i], i + 1));
    await cell.server.close();
    const checked = checkCell(adapter, cell, runs);
    return { status: checked.pass ? "pass" : "fail", detail: checked.detail, wallMs: Date.now() - started, info: checked.info, exitCodes: runs.map((r) => r.exitCode), timedOut: runs.some((r) => r.timedOut) };
  } catch (error) {
    try { await cell.server?.close(); } catch { /* closed */ }
    return { status: "error", detail: `harness error: ${error.stack || error}`, wallMs: Date.now() - started };
  }
}

/**
 * Joins the results of the repeated runs of a scenario into one result. It passes only when every
 * run passed, and `passes` and `runs` say how many did.
 * @param results - the result of each run
 */
function combineRuns(results) {
  const passes = results.filter((r) => r.status === "pass").length;
  const first = results.find((r) => r.status !== "pass") || results[0];
  const status = passes === results.length ? "pass" : first.status === "pass" ? "fail" : first.status;
  const detail = passes === results.length ? results[0].detail : `${passes}/${results.length} runs passed. A failed run: ${first.detail}`;
  return { ...first, status, detail, passes, runs: results.length, wallMs: results.reduce((sum, r) => sum + r.wallMs, 0) };
}

/**
 * Runs one scenario on one agent. A scenario with `repeat: N` runs N times in separate cell folders next to it
 * and passes only when all N runs pass, for behavior that depends on timing. Other scenarios run once.
 * @param scenario - the scenario
 * @param adapter - the agent adapter module
 * @param dir - the cell folder
 */
export async function runCell(scenario, adapter, dir) {
  const times = scenario.repeat || 1;
  if (times <= 1) return runOnce(scenario, adapter, dir);
  const results = [];
  for (let i = 1; i <= times; i += 1) {
    const result = await runOnce(scenario, adapter, `${dir}-run-${i}`);
    if (result.status === "cannot_express") return result;
    results.push(result);
  }
  return combineRuns(results);
}
