// The part of the conformance hook program that decides what a hook does for one event: it logs
// the run, finds the changed files for hooks that filter by path, acts out the behavior and renders
// the answer. `hook.mjs` (one process for each event, or one persistent process) and
// `httpHookServer.mjs` (one HTTP server process) both call it.

import fs from "node:fs";
import path from "node:path";
import { act, stdoutOf } from "./behavior.mjs";
import { snapshotFolder, changedBetween } from "./files.mjs";
import { matchesAnyGlob } from "./glob.mjs";

/**
 * Appends one line to the hook log.
 * @param spec - the hook spec
 * @param event - the event
 * @param input - the JSON the hook received
 * @param extra - extra fields for the line
 */
function logRun(spec, event, input, extra) {
  if (spec.noLog) return;
  fs.mkdirSync(path.dirname(spec.log), { recursive: true });
  const line = { kind: "run", hook: spec.name, event, input, pid: process.pid, t: Date.now(), phase: process.env.CONFORMANCE_PHASE || "1", ...extra };
  fs.appendFileSync(spec.log, `${JSON.stringify(line)}\n`);
}

/**
 * For a hook that runs only when the run changed a file, compares the project folder with the snapshot
 * taken before the agent started. Returns the changed files.
 * @param spec - the hook spec
 * @param cwd - the project folder
 */
function changedSinceStart(spec, cwd) {
  const file = path.join(spec.state, "initial.json");
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  return changedBetween(before, snapshotFolder(cwd));
}

/**
 * For a hook that only matters when a changed file matches its globs, compares the project folder
 * with the snapshot of the last run and saves a new snapshot. Returns the matching changed files,
 * or null when the hook has no paths matcher.
 * @param spec - the hook spec
 * @param cwd - the project folder
 */
function matchingChangedFiles(spec, cwd) {
  if (spec.whenChanged) return changedSinceStart(spec, cwd);
  if (!spec.paths) return null;
  const file = path.join(spec.state, "snapshot.json");
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const after = snapshotFolder(cwd);
  fs.writeFileSync(file, JSON.stringify(after));
  return changedBetween(before, after).filter((f) => matchesAnyGlob(f, spec.paths));
}

/**
 * Handles one event: logs it, decides, and returns the outcome with its stdout text.
 * @param spec - the hook spec
 * @param form - the answer form
 * @param input - the JSON the hook received
 */
export function handleEvent(spec, form, input) {
  const cwd = input.cwd || process.cwd();
  const matched = matchingChangedFiles(spec, cwd);
  if (matched && matched.length === 0) { logRun(spec, spec.event, input, { acted: false }); return { exit: 0, stdout: "", stderr: "" }; }
  logRun(spec, spec.event, input, { acted: true, changed: matched || undefined });
  const behavior = spec.behavior || {};
  if (behavior.sleep_ms) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, behavior.sleep_ms);
  const outcome = act(behavior, input, { name: spec.name, stateDir: spec.state, cwd });
  const stdout = stdoutOf(outcome, form, spec.event, input);
  logRun(spec, spec.event, null, { kind: "output", stdout: stdout.toString(), stderr: outcome.stderr });
  return { exit: outcome.exit, stdout, stderr: outcome.stderr, answer: outcome.answer };
}
