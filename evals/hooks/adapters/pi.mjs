// pi adapter: pi has no command hooks, so the hooks of a scenario become a generated extension
// (`piHooks.mjs`) that subscribes to the pi events the extension reference documents. The scripted
// model is an OpenAI completions provider in models.json.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { slash, writeSpec, splitHooks, mcpServer, LIB_DIR } from "./common.mjs";

export const name = "pi";
export const COMPACT_REPLIES = 2;
export const FULL_TOKENS = 10000;
const PI_CLI = process.env.PI_CLI_JS || "C:/nvm4w/nodejs/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js";
const PI_HOOKS = path.join(LIB_DIR, "piHooks.mjs");

/**
 * Returns the pi version from its package.json.
 */
export function version() {
  try { return JSON.parse(fs.readFileSync(path.join(path.dirname(PI_CLI), "..", "..", "package.json"), "utf8")).version; } catch { return "unknown"; }
}

/**
 * Says why this agent cannot express a scenario, or null when it can.
 * @param scenario - the scenario
 */
export function cannotExpress(scenario) {
  if (scenario.mode === "acp" || scenario.mode === "terminal") return `no ${scenario.mode} mode to drive`;
  return scenario.unsupported?.pi || null;
}

/**
 * Builds the config entry one hook needs in the extension's JSON.
 * @param cell - the cell
 * @param hook - the neutral hook
 */
function hookEntry(cell, hook) {
  const { file, spec } = writeSpec(cell, hook, "pi", false);
  const entry = { name: hook.name, event: hook.event, matcher: hook.matcher || {}, specPath: file, spec, timeout: hook.timeout, persistent: Boolean(hook.persistent), background: Boolean(hook.background), whenChanged: Boolean(hook.when_changed) };
  if (hook.behavior?.command) entry.run = [hook.behavior.command];
  if (hook.argv) entry.run = hook.argv;
  return entry;
}

/**
 * Writes one extension file that installs a set of hooks, with its config file, and returns the
 * extension path.
 * @param cell - the cell
 * @param file - where to write the extension
 * @param name - a short name for the config file
 * @param hooks - the neutral hooks
 */
function writeExtension(cell, file, name, hooks) {
  const configPath = path.join(cell.dir, "hooks", `pi-${name}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify({ hooks: hooks.map((hook) => hookEntry(cell, hook)) }, null, 2));
  fs.writeFileSync(file, `import { install } from ${JSON.stringify(pathToFileURL(PI_HOOKS).href)};\nexport default function (pi) { install(pi, ${JSON.stringify(configPath)}); }\n`);
  return file;
}

/**
 * Writes models.json and settings.json for the isolated agent folder.
 * @param cell - the cell
 */
function writeAgentDir(cell) {
  fs.mkdirSync(cell.home, { recursive: true });
  const model = { id: "m", name: "m", reasoning: false, contextWindow: cell.scenario.compaction ? 20000 : 200000, maxTokens: 16000, compat: { supportsDeveloperRole: false, supportsStore: false } };
  fs.writeFileSync(path.join(cell.home, "models.json"), JSON.stringify({ providers: { scripted: { baseUrl: `${cell.server.url}/v1`, api: "openai-completions", apiKey: "scripted", models: [model] } } }));
  const settings = { defaultProvider: "scripted", defaultModel: "m", ...(cell.scenario.compaction ? { compaction: { enabled: true, reserveTokens: 16000, keepRecentTokens: 10 } } : {}) };
  fs.writeFileSync(path.join(cell.home, "settings.json"), JSON.stringify(settings));
  if (cell.scenario.mcp) fs.writeFileSync(path.join(cell.home, "mcp.json"), JSON.stringify({ mcpServers: { fake: { ...mcpServer(cell), exposure: "direct" } } }));
}

/**
 * Writes the script that adds a hook extension while the session runs, in the folder pi finds
 * extensions in at startup. pi loads it only at the next start or after a reload.
 * @param cell - the cell
 * @param hook - the deferred neutral hook
 */
export function writeLateHookScript(cell, hook) {
  const late = path.join(cell.home, "extensions", "late-hook.mjs");
  const staged = writeExtension(cell, path.join(cell.dir, "hooks", "late-hook-staged.mjs"), "late", [hook]);
  const script = path.join(cell.dir, "hooks", "add-late-hook.mjs");
  fs.writeFileSync(script, `import fs from "node:fs";\nfs.mkdirSync(${JSON.stringify(path.dirname(late))}, { recursive: true });\nfs.copyFileSync(${JSON.stringify(staged)}, ${JSON.stringify(late)});\n`);
  return `node ${slash(script)}`;
}

/**
 * Prepares the cell and returns the process to run.
 * @param cell - the cell: { scenario, dir, workspace, home, server, hookLog, stateDir, phase, prompt }
 */
export function prepare(cell) {
  writeAgentDir(cell);
  const { user, project } = splitHooks(cell.scenario);
  const args = [PI_CLI, "-p", "--mode", "json", "--offline", "--no-context-files", "--no-skills", "--no-prompt-templates", "--no-themes", "--provider", "scripted", "--model", "m"];
  if (!cell.scenario.mcp) args.push("--no-mcp");
  if (user.length) args.push("-e", writeExtension(cell, path.join(cell.dir, "hooks", "user-ext.mjs"), "user", user));
  if (project.length) writeExtension(cell, path.join(cell.workspace, ".pi", "extensions", "conformance-hooks.js"), "project", project);
  if (process.env.CONFORMANCE_PI_ARGS) args.push(...process.env.CONFORMANCE_PI_ARGS.split(" "));
  args.push("--", cell.prompt);
  const env = { ...process.env, PI_CODING_AGENT_DIR: cell.home, PI_OFFLINE: "1", PI_SKIP_VERSION_CHECK: "1", PI_TELEMETRY: "0", CONFORMANCE_PHASE: String(cell.phase || 1) };
  return { command: process.execPath, args, env, cwd: cell.workspace };
}

/**
 * Records approval of the project folder in pi's trust file, as `/trust` does. pi's trust is for the
 * whole folder, not for the definition of any one extension.
 * @param cell - the cell
 */
export function approveProjectHooks(cell) {
  const key = fs.realpathSync.native(cell.workspace);
  fs.mkdirSync(cell.home, { recursive: true });
  fs.writeFileSync(path.join(cell.home, "trust.json"), `${JSON.stringify({ [key]: true }, null, 2)}
`);
  return { status: 0, text: `trusted ${key}` };
}

/**
 * Lists the files that hold the session record.
 * @param cell - the cell
 */
export function recordFiles(cell) {
  const root = path.join(cell.home, "sessions");
  const out = [];
  const walk = (dir) => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else out.push(p); } };
  walk(root);
  return out;
}
