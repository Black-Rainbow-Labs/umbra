#!/usr/bin/env node
// The one hook program every conformance adapter calls. It reads the event JSON on stdin, appends
// one line to the hook log, then acts out the behavior from its spec file and prints the answer in
// the form the agent expects. With --persistent it reads one JSON line per event and answers one
// JSON line per event, for Umbra's persistent hooks.
//
// usage: node hook.mjs --spec <spec.json> [--form umbra|claudecode|pi] [--input-file <file>] [--persistent]

import fs from "node:fs";
import path from "node:path";
import { act, stdoutOf } from "./behavior.mjs";
import { snapshotFolder, changedBetween } from "./files.mjs";
import { matchesAnyGlob } from "./glob.mjs";

/**
 * Reads the arguments of the command line into { spec, form, persistent }.
 * @param argv - the arguments after the script path
 */
function parseArgv(argv) {
  const out = { persistent: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--spec") out.spec = argv[++i];
    else if (argv[i] === "--form") out.form = argv[++i];
    else if (argv[i] === "--input-file") out.inputFile = argv[++i];
    else if (argv[i] === "--persistent") out.persistent = true;
  }
  return out;
}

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
function handleEvent(spec, form, input) {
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

/**
 * Reads all of stdin as text, or a file when the caller cannot pipe stdin.
 * @param inputFile - a file to read instead of stdin, or undefined
 */
function readStdin(inputFile) {
  try { return fs.readFileSync(inputFile || 0, "utf8"); } catch { return ""; }
}

/**
 * Runs the one shot mode: one event on stdin, an answer on stdout, an exit code.
 * @param spec - the hook spec
 * @param form - the answer form
 * @param inputFile - a file holding the event JSON, or undefined for stdin
 */
function runOneShot(spec, form, inputFile) {
  let input;
  try { input = JSON.parse(readStdin(inputFile)); } catch { input = { unparsed: true }; }
  const outcome = handleEvent(spec, form, input);
  if (outcome.stderr) process.stderr.write(outcome.stderr.endsWith("\n") ? outcome.stderr : `${outcome.stderr}\n`);
  if (outcome.stdout && outcome.stdout.length) fs.writeSync(1, outcome.stdout);
  process.exitCode = outcome.exit;
}

/**
 * Runs the persistent mode: one JSON line in, one JSON line out, until stdin closes.
 * @param spec - the hook spec
 * @param form - the answer form
 */
function runPersistent(spec, form) {
  let pending = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    pending += chunk;
    let at;
    while ((at = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      if (line.trim()) answerLine(spec, form, line);
    }
  });
}

/**
 * Answers one line of the persistent mode.
 * @param spec - the hook spec
 * @param form - the answer form
 * @param line - the JSON line
 */
function answerLine(spec, form, line) {
  let input;
  try { input = JSON.parse(line); } catch { input = { unparsed: true }; }
  const outcome = handleEvent(spec, form, input);
  const answer = { ...(outcome.answer || {}) };
  if (outcome.exit) { answer.exit_code = outcome.exit; if (outcome.stderr && !answer.reason) answer.reason = outcome.stderr; }
  process.stdout.write(`${JSON.stringify(answer)}\n`);
}

const args = parseArgv(process.argv.slice(2));
const spec = JSON.parse(fs.readFileSync(args.spec, "utf8"));
const form = args.form || spec.form || "umbra";
if (args.persistent) runPersistent(spec, form);
else runOneShot(spec, form, args.inputFile);
