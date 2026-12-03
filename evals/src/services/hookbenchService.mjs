// The hookbench command: times a scripted session of 50 bash calls with different hook setups on
// Umbra, Claude Code and pi, and reports the time the hooks add. Every cell runs through the same
// conformance machinery, so it also checks that the session finished and the hooks ran as often as
// they should.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { runCell } from "./conformanceCell.mjs";
import { runDir } from "../repositories/runRepository.mjs";
import { readJsonl } from "../utils/files.mjs";
import { TOOL_CALLS, summarize, writeHookbenchReport } from "./hookbenchReport.mjs";
import * as umbra from "../../hooks/adapters/umbra.mjs";
import * as claudecode from "../../hooks/adapters/claudecode.mjs";
import * as pi from "../../hooks/adapters/pi.mjs";

const BENCH_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "hooks", "bench");
const BASE_UMBRA = "C:/Users/jason/AppData/Local/Programs/umbra/umbra.exe";
const ADAPTERS = { umbra, "umbra-base": umbra, claudecode, pi };
export const ARMS = ["none", "oneshot-native", "oneshot-node", "persistent", "five", "nomatch"];
export const AGENTS = ["umbra", "umbra-base", "claudecode", "pi"];

/**
 * Compiles the native no-op hook program into the run folder when it is not there yet, and returns
 * its path.
 * @param dir - the run folder
 */
function ensureNativeNoop(dir) {
  const exe = path.join(dir, process.platform === "win32" ? "noop.exe" : "noop");
  if (fs.existsSync(exe)) return exe.split(path.sep).join("/");
  const out = spawnSync("rustc", ["-O", path.join(BENCH_DIR, "noop.rs"), "-o", exe], { encoding: "utf8", windowsHide: true });
  if (out.status !== 0) throw new Error(`rustc failed: ${out.stderr}`);
  return exe.split(path.sep).join("/");
}

/**
 * Builds the scripted session: 50 bash calls of `true`, one per reply, then a final text reply.
 */
function sessionScript() {
  const calls = Array.from({ length: TOOL_CALLS }, () => ({ tool_calls: [{ tool: "bash", command: "true" }] }));
  return [...calls, { text: "finished" }];
}

/**
 * Builds the neutral hooks of an arm, each running the given command line.
 * @param arm - the arm name
 * @param programs - { native: [argv], node: [argv] } with the count file already in the argv. Each hook
 * gets its own name as a last argument, because Claude Code runs identical commands only once
 */
function hooksOf(arm, programs) {
  const make = (event, name, tool, argv, extra = {}) => ({ event, name, behavior: {}, matcher: { tool }, argv: argv && [...argv, name], ...extra });
  if (arm === "none") return [];
  if (arm === "oneshot-native") return [make("pre_tool_use", "pre", "bash", programs.native), make("post_tool_use", "post", "bash", programs.native)];
  if (arm === "oneshot-node") return [make("pre_tool_use", "pre", "bash", programs.node), make("post_tool_use", "post", "bash", programs.node)];
  if (arm === "persistent") return [make("pre_tool_use", "pre", "bash", undefined, { persistent: true }), make("post_tool_use", "post", "bash", undefined, { persistent: true })];
  const count = 5;
  const tool = arm === "five" ? "bash" : "edit";
  const events = ["pre_tool_use", "post_tool_use"];
  return events.flatMap((event) => Array.from({ length: count }, (_, i) => make(event, `${event === "pre_tool_use" ? "pre" : "post"}${i + 1}`, tool, programs.node)));
}

/**
 * Builds the checks every cell runs on what the agent left behind.
 * @param arm - the arm name
 */
function checksOf(arm) {
  const checks = [{ type: "completed" }, { type: "request_count", kind: "main", min: TOOL_CALLS + 1 }];
  if (arm !== "persistent") return checks;
  return [...checks, ...["pre", "post"].flatMap((hook) => [{ type: "hook_count", hook, count: TOOL_CALLS }, { type: "hook_pids", hook, max_distinct: 1 }])];
}

/**
 * Builds the neutral scenario object of one arm.
 * @param arm - the arm name
 * @param programs - the hook command lines
 */
function scenarioOf(arm, programs) {
  return { id: arm, group: "bench", title: `hook overhead: ${arm}`, dir: BENCH_DIR, prompt: "Run the scripted task.", stepLimit: 80, hooks: hooksOf(arm, programs), script: sessionScript(), checks: checksOf(arm) };
}

/**
 * Says why an agent cannot run an arm, or null when it can.
 * @param agent - the agent name
 * @param arm - the arm name
 */
function cannotRun(agent, arm) {
  if (agent === "umbra-base" && arm !== "none") return "the installed release has no hooks";
  if (arm === "persistent" && agent !== "umbra") return "no persistent hook process to time";
  return null;
}

/**
 * Counts the hook process starts a cell made: the lines of the count file for the one shot arms, or
 * the distinct process ids in the hook log for persistent hooks.
 * @param arm - the arm name
 * @param dir - the cell folder
 * @param countFile - the count file path
 */
function countStarts(arm, dir, countFile) {
  if (arm === "persistent") return new Set(readJsonl(path.join(dir, "hook-log.jsonl")).filter((e) => e.kind === "run").map((e) => e.pid)).size;
  if (!fs.existsSync(countFile)) return 0;
  return fs.readFileSync(countFile, "utf8").split("\n").filter(Boolean).length;
}

/**
 * Checks the number of hook process starts against what the arm should make, and turns a passing
 * cell into a failing one when it does not match.
 * @param arm - the arm name
 * @param result - the cell result
 * @param starts - the number of hook process starts
 */
function verifyStarts(arm, result, starts) {
  const expected = { none: 0, "oneshot-native": 2 * TOOL_CALLS, "oneshot-node": 2 * TOOL_CALLS, persistent: 2, five: 10 * TOOL_CALLS, nomatch: 0 }[arm];
  if (result.status !== "pass" || starts === expected) return result;
  return { ...result, status: "fail", detail: `${starts} hook processes started, expected ${expected}; ${result.detail}` };
}

/**
 * Runs one cell: one arm on one agent for one repetition.
 * @param ctx - { dir, native, agent, arm, rep }
 */
async function runBenchCell(ctx) {
  const { dir, native, agent, arm, rep } = ctx;
  const cellDir = path.join(dir, "cells", agent, arm, `rep${rep}`);
  fs.mkdirSync(cellDir, { recursive: true });
  const countFile = path.join(cellDir, "hook-count.log").split(path.sep).join("/");
  const node = process.execPath.split(path.sep).join("/");
  const programs = { native: [native, countFile], node: [node, path.join(BENCH_DIR, "noop.mjs").split(path.sep).join("/"), countFile] };
  const previous = agent === "umbra-base" ? umbra.setUmbraBin(BASE_UMBRA) : null;
  try {
    const result = await runCell(scenarioOf(arm, programs), ADAPTERS[agent], cellDir);
    const starts = countStarts(arm, cellDir, countFile);
    return { agent, arm, rep, ...verifyStarts(arm, result, starts), hookStarts: starts };
  } finally {
    if (previous !== null) umbra.setUmbraBin(previous);
  }
}

/**
 * Lists the agent and arm pairs to run, in the order of one repetition.
 * @param agents - the agent names
 * @param arms - the arm names
 */
function pairsOf(agents, arms) {
  return agents.flatMap((agent) => arms.map((arm) => ({ agent, arm })));
}

/**
 * Reads the version of every agent that runs.
 * @param agents - the agent names
 */
function versionsOf(agents) {
  const out = {};
  for (const agent of agents) {
    const previous = agent === "umbra-base" ? umbra.setUmbraBin(BASE_UMBRA) : null;
    out[agent] = ADAPTERS[agent].version();
    if (previous !== null) umbra.setUmbraBin(previous);
  }
  return out;
}

/**
 * Runs the benchmark: every repetition of every agent and arm, interleaved by repetition, and writes
 * results.jsonl, report.md and report.json.
 * @param options - { agents, arms, reps, runId }
 */
export async function runHookbench({ agents, arms, reps, runId }) {
  const dir = runDir(runId);
  fs.mkdirSync(dir, { recursive: true });
  const native = ensureNativeNoop(dir);
  const results = [];
  const log = path.join(dir, "results.jsonl");
  fs.writeFileSync(log, "");
  for (const { agent, arm } of pairsOf(agents, arms)) {
    const reason = cannotRun(agent, arm);
    if (reason) { results.push({ agent, arm, rep: 0, status: "cannot_express", detail: reason, wallMs: 0 }); fs.appendFileSync(log, `${JSON.stringify(results.at(-1))}\n`); }
  }
  for (let rep = 1; rep <= reps; rep += 1) {
    for (const { agent, arm } of pairsOf(agents, arms).filter((p) => !cannotRun(p.agent, p.arm))) {
      const result = await runBenchCell({ dir, native, agent, arm, rep });
      console.log(`rep ${rep} ${agent.padEnd(10)} ${arm.padEnd(15)} ${result.status} ${result.wallMs} ms, ${result.hookStarts} hook starts${result.status === "pass" ? "" : ` - ${String(result.detail).slice(0, 200)}`}`);
      results.push(result);
      fs.appendFileSync(log, `${JSON.stringify(result)}\n`);
    }
  }
  const summary = summarize(results, agents, arms);
  console.log(`report: ${writeHookbenchReport(dir, summary, { runId, reps, versions: versionsOf(agents) })}`);
}
