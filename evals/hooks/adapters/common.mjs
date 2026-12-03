// Helpers the three adapters share: the hook program command, the wrapper scripts for the
// platform scenarios, and the neutral hook fields.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { snapshotFolder } from "../conformance/lib/files.mjs";

export const LIB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "conformance", "lib");
export const HOOK_PROGRAM = path.join(LIB_DIR, "hook.mjs");
export const FAKE_MCP = path.join(LIB_DIR, "fakeMcp.mjs");

/**
 * Converts a path to forward slashes, which every agent's shell and TOML parser accepts.
 * @param p - the path
 */
export function slash(p) {
  return p.split(path.sep).join("/");
}

/**
 * Returns the script kind a hook uses on this operating system. A scenario gives either one kind
 * or an object with the kind for `win32` and a default.
 * @param hook - the neutral hook
 */
export function scriptKindOf(hook) {
  const kind = hook.script || "node";
  if (typeof kind === "string") return kind;
  return kind[process.platform] || kind.default || "node";
}

/**
 * Writes the spec file one hook reads when it runs and returns its path.
 * @param cell - the cell
 * @param hook - the neutral hook
 * @param form - umbra, claudecode or pi
 * @param selfFilter - true when the agent cannot match changed paths itself, so the hook program must
 * @param overrides - fields that replace the spec's own, for a helper hook that is not logged
 * A hook with `spec_name` writes the spec of the hook it names, so the two run the same program.
 */
export function writeSpec(cell, hook, form, selfFilter, overrides = {}) {
  fs.mkdirSync(path.join(cell.dir, "hooks"), { recursive: true });
  // `spec_name` makes a hook share another hook's spec file, so both start the same program.
  const name = hook.spec_name || hook.name;
  const spec = { name, event: hook.event, behavior: hook.behavior || {}, log: cell.hookLog, state: path.join(cell.stateDir, name), form, ...overrides };
  if (selfFilter && hook.matcher?.paths) spec.paths = hook.matcher.paths;
  if (selfFilter && hook.when_changed) spec.whenChanged = true;
  const file = path.join(cell.dir, "hooks", `${spec.name}.spec.json`);
  fs.writeFileSync(file, JSON.stringify(spec, null, 2));
  if (spec.paths || spec.whenChanged) writeInitialSnapshot(spec, cell);
  return { file, spec };
}

/**
 * Writes a wrapper script of a kind (cmd, ps1 or sh) that runs the hook program, and returns its
 * path. With `crlf` the file has Windows line ends.
 * @param cell - the cell
 * @param hook - the neutral hook
 * @param kind - cmd, ps1 or sh
 * @param base - the node command line the wrapper runs, as an array
 */
function writeWrapper(cell, hook, kind, base) {
  const dir = path.join(cell.dir, "hooks");
  const quoted = base.map((a) => `"${a}"`).join(" ");
  const bodies = {
    cmd: `@echo off\r\n${quoted}\r\nexit /b %ERRORLEVEL%\r\n`,
    ps1: `& ${quoted}\nexit $LASTEXITCODE\n`,
    sh: `#!/bin/sh\nexec ${quoted}\n`,
  };
  const file = path.join(dir, `${hook.name}.${kind}`);
  const text = hook.crlf ? bodies[kind].replace(/\r?\n/g, "\r\n") : bodies[kind];
  fs.writeFileSync(file, text);
  if (kind === "sh") fs.chmodSync(file, 0o755);
  return file;
}

/**
 * Builds the argument list that starts a hook: the hook program through node, a wrapper script of the
 * platform kind, a command that does not exist, or the hook program with CRLF line ends.
 * @param cell - the cell
 * @param hook - the neutral hook
 * @param specFile - the hook's spec file
 * @param form - umbra, claudecode or pi
 */
export function hookArgv(cell, hook, specFile, form) {
  if (hook.argv) return hook.argv;
  if (hook.behavior?.command) return [hook.behavior.command];
  const persistent = hook.persistent ? ["--persistent"] : [];
  const node = [slash(process.execPath), slash(HOOK_PROGRAM), "--spec", slash(specFile), "--form", form, ...persistent];
  const kind = scriptKindOf(hook);
  if (kind === "node" && hook.crlf) return [slash(process.execPath), slash(writeCrlfProgram(cell, hook)), "--spec", slash(specFile), "--form", form];
  if (kind === "node") return node;
  return [slash(writeWrapper(cell, hook, kind, node))];
}

/**
 * Writes a small program with CRLF line ends that loads the hook program, so a script saved with
 * Windows line ends is what runs.
 * @param cell - the cell
 * @param hook - the neutral hook
 */
function writeCrlfProgram(cell, hook) {
  const file = path.join(cell.dir, "hooks", `${hook.name}-crlf.mjs`);
  fs.writeFileSync(file, `// A hook script saved with Windows line ends.\r\nimport ${JSON.stringify(pathToFileURL(HOOK_PROGRAM).href)};\r\n`);
  return file;
}

/**
 * Quotes one argument for a POSIX shell, which is how Claude Code runs a command string.
 * @param arg - the argument
 */
export function shellQuote(arg) {
  return /^[A-Za-z0-9_./:=@%+-]+$/.test(arg) ? arg : `"${String(arg).replace(/(["\$`])/g, "\$1")}"`;
}

/**
 * Lists the neutral hooks of a scenario that start with the session (not the ones added later by
 * a command in the script), split into user level and project level. A hook's own `project` field
 * (true or false) decides its level; without it the scenario's `projectHooks` decides.
 * @param scenario - the scenario
 */
export function splitHooks(scenario) {
  const all = (scenario.hooks || []).filter((hook) => !hook.deferred);
  const isProject = (hook) => (hook.project !== undefined ? Boolean(hook.project) : Boolean(scenario.projectHooks));
  return { user: all.filter((h) => !isProject(h)), project: all.filter(isProject) };
}

/**
 * Returns the scripted MCP server settings used by the scenarios that call MCP tools.
 * @param cell - the cell
 */
export function mcpServer(cell) {
  return { command: slash(process.execPath), args: [slash(FAKE_MCP)], env: { FAKE_MCP_ROOT: slash(cell.workspace) } };
}

/**
 * Saves the workspace as it is before the agent starts, so a hook that has to find out for itself
 * which files changed (Claude Code and pi do not report changed files) has a starting point.
 * @param spec - the hook spec
 * @param cell - the cell
 */
function writeInitialSnapshot(spec, cell) {
  fs.mkdirSync(spec.state, { recursive: true });
  const snapshot = JSON.stringify(snapshotFolder(cell.workspace));
  fs.writeFileSync(path.join(spec.state, "snapshot.json"), snapshot);
  fs.writeFileSync(path.join(spec.state, "initial.json"), snapshot);
}
