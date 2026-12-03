// The command Claude Code runs for a task hook (task-3172). Claude Code's matcher is a tool name,
// so it cannot express `command` or `paths`. This script reads the hook input from stdin, exits 0
// without output when the call does not match, and otherwise runs the task's hook program and passes
// its stdout, stderr and exit code through. Usage: node hookFilter.mjs <spec.json>

import fs from "node:fs";
import { callMatches } from "./toolFilter.mjs";
import { runHookProgram, logHookRun } from "./hookRun.mjs";

/**
 * Parses the hook input, treating text that is not a JSON object as an empty input.
 * @param text - the stdin text
 */
function parseInput(text) {
  try { const value = JSON.parse(text); return value && typeof value === "object" ? value : {}; } catch { return {}; }
}

/**
 * Rewrites the event name in the hook's JSON output, for a `post_compact` hook that Claude Code runs
 * as a `SessionStart` hook with the source `compact` (its PostCompact event cannot add context).
 * @param stdout - the hook's stdout
 * @param eventName - the event name Claude Code is running
 */
function renameOutputEvent(stdout, eventName) {
  try {
    const value = JSON.parse(stdout);
    if (value?.hookSpecificOutput) value.hookSpecificOutput.hookEventName = eventName;
    return JSON.stringify(value);
  } catch { return stdout; }
}

/**
 * Runs the filter: match, run the hook program, write its output and set the exit code.
 */
function main() {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const text = fs.readFileSync(0, "utf8");
  const input = parseInput(text);
  if (!callMatches(spec, input)) { logHookRun(spec, { ran: false }); return 0; }
  const asked = spec.asEvent ? JSON.stringify({ ...input, hook_event_name: spec.asEvent }) : text;
  const result = runHookProgram(spec, asked);
  logHookRun(spec, { ran: true, status: result.status, ms: result.ms });
  process.stdout.write(spec.asEvent && spec.outputEvent ? renameOutputEvent(result.stdout, spec.outputEvent) : result.stdout);
  process.stderr.write(result.stderr);
  return result.status;
}

process.exitCode = main();
