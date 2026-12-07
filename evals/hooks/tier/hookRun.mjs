// Runs a task hook's program for the wrappers (hookFilter.mjs for Claude Code, piShim.mjs for pi) and
// records each run, so a cell can say how many times its hooks ran.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const HOOK_LOG_NAME = "tier-hooks.jsonl";

/**
 * Starts the hook's program with the workspace as the working folder and the hook input on stdin.
 * A program named `node` runs with the node that runs the wrapper.
 * @param spec - { run: string[], workspace: string, timeout?: number }
 * @param stdinText - the hook input as JSON text
 */
export function runHookProgram(spec, stdinText) {
  const started = Date.now();
  const program = spec.run[0] === "node" ? process.execPath : spec.run[0];
  const out = spawnSync(program, spec.run.slice(1), { cwd: spec.workspace, input: stdinText, encoding: "utf8", windowsHide: true, timeout: (spec.timeout || 60) * 1000 });
  const status = out.error ? 127 : out.status ?? 1;
  const stderr = out.error ? `${out.stderr || ""}${out.error.message}` : out.stderr || "";
  return { status, stdout: out.stdout || "", stderr, ms: Date.now() - started };
}

/**
 * Appends one line to the cell's hook log: the hook, whether it ran, and its exit code.
 * @param spec - the wrapper spec, with `log`, `name` and `event`
 * @param record - { ran: boolean, status?: number, ms?: number }
 */
export function logHookRun(spec, record) {
  if (!spec.log) return;
  fs.mkdirSync(path.dirname(spec.log), { recursive: true });
  fs.appendFileSync(spec.log, `${JSON.stringify({ hook: spec.name, event: spec.event, at: Date.now(), ...record })}\n`);
}

/**
 * Reads the hook log of a phase and counts the runs and the failures. A run fails when the hook
 * exited with a code other than 0 and 2 (2 is a block, which is a result and not a failure).
 * @param file - the hook log path
 */
export function countHookLog(file) {
  if (!fs.existsSync(file)) return { hookRuns: 0, hookFailures: 0, hookBlocks: 0 };
  const rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter((row) => row?.ran);
  return { hookRuns: rows.length, hookFailures: rows.filter((r) => r.status !== 0 && r.status !== 2).length, hookBlocks: rows.filter((r) => r.status === 2).length };
}
