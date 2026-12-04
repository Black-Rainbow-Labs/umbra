// Umbra adapter: turns a neutral scenario into Umbra's config.toml with hooks in the form the hooks
// design gives (`[[hooks.pre_tool_use]]` with `name`, `tool`, `command`, `paths`, `run`), an isolated
// home, and the scripted model as an OpenAI provider. Umbra has hooks only once the hooks feature is
// built, so before that every scenario that needs a hook fails here.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { slash, writeSpec, hookArgv, splitHooks, mcpServer } from "./common.mjs";

export const name = "umbra";
export const COMPACT_REPLIES = 1;
export const FULL_TOKENS = 5000;
let umbraBin = process.env.UMBRA_BIN || "umbra";

/**
 * Replaces the Umbra binary the adapter launches, for a benchmark that compares two builds. Returns
 * the binary that was in use, so the caller can put it back. Without a call the adapter keeps using
 * the `UMBRA_BIN` environment variable.
 * @param bin - the path of the binary to launch from now on
 */
export function setUmbraBin(bin) {
  const previous = umbraBin;
  umbraBin = bin;
  return previous;
}

/**
 * Returns the version string of the Umbra binary.
 */
export function version() {
  const out = spawnSync(umbraBin, ["--version"], { encoding: "utf8", windowsHide: true });
  return (out.stdout || "").trim() || "unknown";
}

/**
 * Says why this agent cannot express a scenario, or null when it can. Umbra can express all of them.
 * @param scenario - the scenario
 */
export function cannotExpress(scenario) {
  return scenario.unsupported?.umbra || null;
}

/**
 * Formats a TOML string array on one line.
 * @param list - the strings
 */
function tomlList(list) {
  return `[${list.map((item) => JSON.stringify(item)).join(", ")}]`;
}

/**
 * Builds the TOML lines of one hook table.
 * @param cell - the cell
 * @param hook - the neutral hook
 */
function hookToml(cell, hook) {
  const { file } = writeSpec(cell, hook, "umbra", false);
  const m = hook.matcher || {};
  const lines = [`[[hooks.${hook.event}]]`, `name = ${JSON.stringify(hook.name)}`];
  if (m.tool) lines.push(`tool = ${JSON.stringify(m.tool)}`);
  if (m.command) lines.push(`command = ${JSON.stringify(m.command)}`);
  if (m.paths) lines.push(`paths = ${tomlList(m.paths)}`);
  lines.push(`run = ${tomlList(hookArgv(cell, hook, file, "umbra"))}`);
  if (hook.timeout) lines.push(`timeout = ${hook.timeout}`);
  if (hook.persistent) lines.push("persistent = true");
  if (hook.background) lines.push("background = true");
  if (hook.when_changed) lines.push("when_changed = true");
  if (hook.on_error) lines.push(`on_error = ${JSON.stringify(hook.on_error)}`);
  return lines;
}

/**
 * Builds the `[hooks]` table with the scalar settings and every hook table.
 * @param cell - the cell
 * @param hooks - the neutral hooks
 */
function hooksToml(cell, hooks) {
  const settings = { ...(cell.scenario.stopCap ? { max_stop_blocks: cell.scenario.stopCap } : {}), ...(cell.scenario.hookSettings || {}) };
  const scalars = Object.entries(settings).map(([key, value]) => `${key} = ${typeof value === "string" ? JSON.stringify(value) : value}`);
  return ["[hooks]", ...scalars, "", ...hooks.flatMap((hook) => [...hookToml(cell, hook), ""])];
}

/**
 * Builds the compaction table that makes Umbra compact after a reply that reports a full context.
 */
function compactionToml() {
  return ["[compaction]", "context_window = 4000", "trigger_ratio = 0.5", "target_ratio = 0.05", "keep_recent_ratio = 0.001", "mask_min_chars = 100", "min_reclaim_ratio = 0", "min_reclaim_max = 0", "keep_first_max = 0", ""];
}

/**
 * Writes the user config (provider, hooks, MCP server, compaction) and the project config.
 * @param cell - the cell
 */
function writeConfigs(cell) {
  const { user, project } = splitHooks(cell.scenario);
  const dir = path.join(cell.home, ".umbra");
  fs.mkdirSync(dir, { recursive: true });
  const lines = [`model = "scripted/m"`, "", "[providers.scripted]", `kind = "openai"`, `base_url = "${cell.server.url}/v1"`, ""];
  if (cell.scenario.mcp) {
    const server = mcpServer(cell);
    lines.push("[mcp_servers.fake]", `command = ${JSON.stringify(server.command)}`, `args = ${tomlList(server.args)}`, `env = { FAKE_MCP_ROOT = ${JSON.stringify(server.env.FAKE_MCP_ROOT)} }`, "");
  }
  if (cell.scenario.compaction) lines.push(...compactionToml());
  lines.push(...hooksToml(cell, user));
  fs.writeFileSync(path.join(dir, "config.toml"), lines.join("\n"));
  if (project.length) {
    fs.mkdirSync(path.join(cell.workspace, ".umbra"), { recursive: true });
    fs.writeFileSync(path.join(cell.workspace, ".umbra", "config.toml"), hooksToml(cell, project).join("\n"));
  }
}

/**
 * Writes the script that adds a hook to the user config while the session runs.
 * @param cell - the cell
 * @param hook - the deferred neutral hook
 */
export function writeLateHookScript(cell, hook) {
  const text = hookToml(cell, hook).join("\n");
  const script = path.join(cell.dir, "hooks", "add-late-hook.mjs");
  fs.writeFileSync(script, `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(path.join(cell.home, ".umbra", "config.toml"))}, ${JSON.stringify(`\n${text}\n`)});\n`);
  return `node ${slash(script)}`;
}

/**
 * Builds the environment of an Umbra run.
 * @param cell - the cell
 */
function launchEnv(cell) {
  return { ...process.env, UMBRA_HOME_OVERRIDE: cell.home, UMBRA_BANNER: "0", UMBRA_STATUS_BAR: "0", UMBRA_FULLSCREEN: "0", UMBRA_EVAL: "1", UMBRA_TELEMETRY: "off", CONFORMANCE_PHASE: String(cell.phase || 1) };
}

/**
 * Builds the shared flags of an Umbra launch.
 * @param cell - the cell
 */
function commonFlags(cell) {
  const flags = ["-m", "scripted/m", "--yolo", "--no-skills", "--no-instructions", "--step-limit", String(cell.scenario.stepLimit || 40), "--cwd", cell.workspace];
  if (!cell.scenario.mcp) flags.push("--no-mcp");
  if (cell.scenario.umbraFlags) flags.push(...cell.scenario.umbraFlags);
  return flags;
}

/**
 * Prepares the cell and returns the process to run: `-t` print mode, `acp` over JSON-RPC, or a
 * terminal session fed from stdin.
 * @param cell - the cell: { scenario, dir, workspace, home, server, hookLog, stateDir, phase, prompt }
 */
export function prepare(cell) {
  writeConfigs(cell);
  const env = launchEnv(cell);
  const mode = cell.scenario.mode || "print";
  if (mode === "acp") return { command: umbraBin, args: ["acp", ...commonFlags(cell)], env, cwd: cell.workspace, driver: "acp", prompt: cell.prompt };
  if (mode === "terminal") return { command: umbraBin, args: [...commonFlags(cell), "--no-fullscreen", "--no-status-bar", "--exit-immediately"], env, cwd: cell.workspace, driver: "stdin", stdinLines: (cell.scenario.stdin || ["{prompt}"]).map((line) => (line === "{prompt}" ? cell.prompt : line)) };
  return { command: umbraBin, args: [...commonFlags(cell), "--quiet", "--no-fullscreen", "--no-status-bar", "--exit-immediately", "-t", cell.prompt], env, cwd: cell.workspace };
}

/**
 * Runs the step that approves the project's hooks, `umbra hooks trust`, in the workspace.
 * @param cell - the cell
 */
export function approveProjectHooks(cell) {
  const out = spawnSync(umbraBin, ["hooks", "trust"], { cwd: cell.workspace, env: launchEnv(cell), encoding: "utf8", windowsHide: true, input: "y\n", timeout: 30000 });
  return { status: out.status, text: `${out.stdout || ""}${out.stderr || ""}` };
}

/**
 * Lists the files that hold the session record: the session journals, trajectories and the hook
 * records Umbra writes.
 * @param cell - the cell
 */
export function recordFiles(cell) {
  const out = [];
  const walk = (dir) => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else out.push(p); } };
  walk(path.join(cell.home, ".umbra", "sessions"));
  walk(path.join(cell.home, ".umbra", "trajectories"));
  return out;
}
