// Ways to run a prepared cell: a plain process, Umbra's ACP server driven over JSON-RPC, and a
// terminal session fed lines on stdin.

import fs from "node:fs";
import { spawn } from "node:child_process";
import { runProcess, killProcessTree } from "../../src/utils/process.mjs";

/**
 * Runs a prepared command with stdout and stderr in files and a time limit.
 * @param spec - what the adapter's prepare returned
 * @param paths - { stdoutPath, stderrPath }
 * @param timeoutMs - the time limit
 */
export async function runPlain(spec, paths, timeoutMs) {
  const run = runProcess({ command: spec.command, args: spec.args, cwd: spec.cwd, env: spec.env, stdoutPath: paths.stdoutPath, stderrPath: paths.stderrPath, timeoutSeconds: timeoutMs / 1000 });
  const result = await run.done;
  return { exitCode: result.exitCode, timedOut: result.timedOut, wallMs: result.wallMs, spawnError: result.spawnError };
}

/**
 * Sends one JSON-RPC request and resolves with its answer while the reader loop collects the rest.
 * @param session - { write, waiters, nextId }
 * @param method - the method
 * @param params - the parameters
 */
function rpc(session, method, params) {
  const id = session.nextId++;
  return new Promise((resolve) => { session.waiters.set(id, resolve); session.write({ jsonrpc: "2.0", id, method, params }); });
}

/**
 * Handles one line the ACP server wrote: an answer to a request of ours, or a request of its own
 * (a permission question), which is answered with the first allow option.
 * @param session - the rpc session
 * @param line - the stdout line
 */
function onAcpLine(session, line) {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id !== undefined && !message.method && session.waiters.has(message.id)) { session.waiters.get(message.id)(message); session.waiters.delete(message.id); return; }
  if (message.id !== undefined && message.method) {
    const options = message.params?.options || [];
    const allow = options.find((o) => /allow/i.test(o.kind || o.optionId || "")) || options[0];
    session.write({ jsonrpc: "2.0", id: message.id, result: allow ? { outcome: { outcome: "selected", optionId: allow.optionId } } : {} });
  }
}

/**
 * Runs `umbra acp`: initialize, open a session, switch to yolo, send the prompt, wait for the answer.
 * stdout of the server is written to the stdout file as it arrives.
 * @param spec - what the adapter's prepare returned (with `prompt`)
 * @param paths - { stdoutPath, stderrPath }
 * @param timeoutMs - the time limit
 */
export async function runAcp(spec, paths, timeoutMs) {
  const out = fs.openSync(paths.stdoutPath, "w");
  const err = fs.openSync(paths.stderrPath, "w");
  const started = Date.now();
  const child = spawn(spec.command, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ["pipe", "pipe", err], windowsHide: true });
  const session = { nextId: 1, waiters: new Map(), write: (value) => child.stdin.write(`${JSON.stringify(value)}\n`) };
  let pending = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { fs.writeSync(out, chunk); pending += chunk; let at; while ((at = pending.indexOf("\n")) >= 0) { onAcpLine(session, pending.slice(0, at)); pending = pending.slice(at + 1); } });
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  const timer = setTimeout(() => killProcessTree(child.pid), timeoutMs);
  const finish = async (timedOut) => { try { child.stdin.end(); } catch { /* closed */ } const code = await Promise.race([exited, new Promise((r) => setTimeout(() => r("stuck"), 15000))]); if (code === "stuck") killProcessTree(child.pid); clearTimeout(timer); fs.closeSync(out); fs.closeSync(err); return { exitCode: code === "stuck" ? null : code, timedOut, wallMs: Date.now() - started }; };
  try {
    await rpc(session, "initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "conformance", version: "1" } });
    const opened = await Promise.race([rpc(session, "session/new", { cwd: spec.cwd.split("\\").join("/"), mcpServers: [] }), exited.then(() => null)]);
    const id = opened?.result?.sessionId;
    if (id) {
      await rpc(session, "session/set_config_option", { sessionId: id, configId: "mode", value: "yolo" });
      await Promise.race([rpc(session, "session/prompt", { sessionId: id, prompt: [{ type: "text", text: spec.prompt }] }), exited.then(() => null), new Promise((r) => setTimeout(() => r(null), timeoutMs))]);
    }
  } catch { /* the server went away */ }
  return finish(Date.now() - started >= timeoutMs);
}

/**
 * Runs a command with lines fed to its stdin one second apart, as a person typing in a terminal.
 * @param spec - what the adapter's prepare returned (with `stdinLines`)
 * @param paths - { stdoutPath, stderrPath }
 * @param timeoutMs - the time limit
 */
export async function runWithStdin(spec, paths, timeoutMs) {
  const out = fs.openSync(paths.stdoutPath, "w");
  const err = fs.openSync(paths.stderrPath, "w");
  const started = Date.now();
  const child = spawn(spec.command, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ["pipe", out, err], windowsHide: true });
  const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  const timer = setTimeout(() => killProcessTree(child.pid), timeoutMs);
  for (const line of spec.stdinLines || []) { await new Promise((r) => setTimeout(r, 1000)); try { child.stdin.write(`${line}\n`); } catch { break; } }
  try { child.stdin.end(); } catch { /* closed */ }
  const code = await exited;
  clearTimeout(timer);
  fs.closeSync(out);
  fs.closeSync(err);
  return { exitCode: code, timedOut: Date.now() - started >= timeoutMs, wallMs: Date.now() - started };
}

/**
 * Runs a prepared cell with the driver the adapter chose.
 * @param spec - what the adapter's prepare returned
 * @param paths - { stdoutPath, stderrPath }
 * @param timeoutMs - the time limit
 */
export function runCellProcess(spec, paths, timeoutMs) {
  if (spec.driver === "acp") return runAcp(spec, paths, timeoutMs);
  if (spec.driver === "stdin") return runWithStdin(spec, paths, timeoutMs);
  return runPlain(spec, paths, timeoutMs);
}
