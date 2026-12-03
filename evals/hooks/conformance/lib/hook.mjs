#!/usr/bin/env node
// The one hook program every conformance adapter calls. It reads the event JSON on stdin, appends
// one line to the hook log, then acts out the behavior from its spec file and prints the answer in
// the form the agent expects. With --persistent it reads one JSON line per event and answers one
// JSON line per event, for Umbra's persistent hooks.
//
// usage: node hook.mjs --spec <spec.json> [--form umbra|claudecode|pi] [--input-file <file>] [--persistent]

import fs from "node:fs";
import { handleEvent } from "./hookCore.mjs";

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
