// The program the pi extension runs for a task hook (task-3172). pi.exec gives a program no stdin, so
// the extension passes the event in a file (`--input-file`) and expects its own answer format
// (`decision`, `reason`, `context`, `updated_input`) on stdout. This script applies the hook's
// matcher, runs the task's hook program with the event on stdin, and turns the Claude Code answer
// (`hookSpecificOutput`) into the extension's answer. A block (exit 2) passes through.
// Usage: node piShim.mjs <spec.json> --input-file <event.json>

import fs from "node:fs";
import { callMatches } from "./toolFilter.mjs";
import { runHookProgram, logHookRun } from "./hookRun.mjs";

/**
 * Returns the value that follows a flag in the arguments.
 * @param args - the process arguments
 * @param flag - the flag name
 */
function flagValue(args, flag) {
  const index = args.indexOf(flag);
  return index < 0 ? null : args[index + 1];
}

/**
 * Turns the JSON a Claude Code hook printed into the pi extension's answer object.
 * @param value - the parsed stdout of the hook
 */
export function translateAnswer(value) {
  const specific = value.hookSpecificOutput || {};
  const out = {};
  const context = specific.additionalContext ?? value.context;
  if (context !== undefined) out.context = context;
  const decision = specific.permissionDecision ?? value.decision;
  if (decision === "deny" || decision === "block") Object.assign(out, { decision, reason: specific.permissionDecisionReason ?? value.reason ?? "" });
  if (specific.updatedInput !== undefined) out.updated_input = specific.updatedInput;
  if (value.updated_input !== undefined) out.updated_input = value.updated_input;
  return out;
}

/**
 * Translates the hook's stdout: a JSON object becomes the extension's answer, other text passes through.
 * @param stdout - the hook's stdout
 */
function translateStdout(stdout) {
  const text = stdout.trim();
  if (!text) return "";
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? JSON.stringify(translateAnswer(value)) : stdout;
  } catch { return stdout; }
}

/**
 * Runs the shim: match, run the hook program with the event on stdin, answer in the extension's form.
 */
function main() {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const input = JSON.parse(fs.readFileSync(flagValue(process.argv, "--input-file"), "utf8"));
  if (!callMatches(spec, input)) { logHookRun(spec, { ran: false }); return 0; }
  const result = runHookProgram(spec, JSON.stringify(input));
  logHookRun(spec, { ran: true, status: result.status, ms: result.ms });
  if (result.status === 0) process.stdout.write(translateStdout(result.stdout));
  process.stderr.write(result.stderr);
  return result.status;
}

if (process.argv[1] && process.argv[1].endsWith("piShim.mjs")) process.exitCode = main();
