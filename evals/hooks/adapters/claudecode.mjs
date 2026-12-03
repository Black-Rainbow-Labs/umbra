// Claude Code adapter: turns a neutral scenario into a Claude Code settings.json with hooks in the
// documented form, an isolated config folder, and the scripted model as the API endpoint.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { agentToolName } from "../conformance/lib/toolNames.mjs";
import { slash, writeSpec, hookArgv, shellQuote, splitHooks, mcpServer, scriptKindOf } from "./common.mjs";

export const name = "claudecode";
export const COMPACT_REPLIES = 2;
export const FULL_TOKENS = 900000;
const CLAUDE_BIN = process.env.CLAUDE_CODE_BIN || "claude";
const DROPPED = [/^CLAUDECODE/, /^CLAUDE_CODE_/, /^CLAUDE_AGENT_/, /^CLAUDE_PID$/, /^CLAUDE_EFFORT$/, /^CLAUDE_SKIP_TOKEN$/, /^AI_AGENT/, /^ANTHROPIC_/];
const EVENTS = { pre_tool_use: "PreToolUse", post_tool_use: "PostToolUse", user_prompt_submit: "UserPromptSubmit", session_start: "SessionStart", stop: "Stop", pre_compact: "PreCompact", post_compact: "PostCompact", notification: "Notification", session_end: "SessionEnd" };
const FILE_TOOLS = "Bash|Edit|Write|MultiEdit|mcp__.*";

/**
 * Returns the version string of the Claude Code binary.
 */
export function version() {
  const out = spawnSync(CLAUDE_BIN, ["--version"], { encoding: "utf8", windowsHide: true });
  return (out.stdout || "").trim() || "unknown";
}

/**
 * Says why this agent cannot express a scenario, or null when it can.
 * @param scenario - the scenario
 */
export function cannotExpress(scenario) {
  if (scenario.mode === "acp" || scenario.mode === "terminal") return `no ${scenario.mode} mode to drive`;
  return scenario.unsupported?.claudecode || null;
}

/**
 * Builds the `matcher` and `if` of a hook group from the neutral matcher. A tool name is the matcher
 * (Claude Code matches the tool name), a bash command filter becomes an `if` permission rule, and a
 * paths matcher means any tool that can change files (the hook program checks the paths itself).
 * @param hook - the neutral hook
 */
function matcherOf(hook) {
  const m = hook.matcher || {};
  const toolEvent = hook.event === "pre_tool_use" || hook.event === "post_tool_use";
  if (!toolEvent) return {};
  if (m.tool) return { matcher: agentToolName("claudecode", m.tool), ...(m.command_glob ? { if: `Bash(${m.command_glob})` } : {}) };
  if (m.command_glob) return { matcher: "Bash", if: `Bash(${m.command_glob})` };
  if (m.paths) return { matcher: FILE_TOOLS };
  return {};
}

/**
 * Builds the handler object (`type: command`) for a hook.
 * @param cell - the cell
 * @param hook - the neutral hook
 */
function handlerOf(cell, hook) {
  const { file } = writeSpec(cell, hook, "claudecode", true);
  const argv = hookArgv(cell, hook, file, "claudecode");
  const kind = scriptKindOf(hook);
  const handler = { type: "command", command: argv.map(shellQuote).join(" ") };
  if (process.platform === "win32" && kind === "cmd") Object.assign(handler, { shell: "powershell", command: `& "${argv[0]}"` });
  if (process.platform === "win32" && kind === "ps1") Object.assign(handler, { shell: "powershell", command: `& pwsh -NoProfile -File "${argv[0]}"` });
  if (hook.timeout) handler.timeout = hook.timeout;
  if (hook.background) handler.async = true;
  return handler;
}

/**
 * Builds one matcher group of the settings file for a hook: the matcher, and a handler that carries
 * the `if` rule when the hook filters bash commands.
 * @param cell - the cell
 * @param hook - the neutral hook
 */
function groupOf(cell, hook) {
  const { matcher, if: condition } = matcherOf(hook);
  const handler = handlerOf(cell, hook);
  if (condition) handler.if = condition;
  return { ...(matcher !== undefined ? { matcher } : {}), hooks: [handler] };
}

/**
 * Builds the group that returns a post_compact hook's context. Claude Code's PostCompact event
 * cannot add context, but a SessionStart hook with the source `compact` can, which is the documented
 * way to add text after a compaction. The helper hook is not logged, so the hook's own runs are
 * counted once.
 * @param cell - the cell
 * @param hook - the neutral post_compact hook
 */
function compactContextGroup(cell, hook) {
  const helper = { ...hook, event: "session_start", name: `${hook.name}-compact-context` };
  const { file } = writeSpec(cell, helper, "claudecode", false, { noLog: true });
  const argv = hookArgv(cell, helper, file, "claudecode");
  return { matcher: "compact", hooks: [{ type: "command", command: argv.map(shellQuote).join(" ") }] };
}

/**
 * Builds the `hooks` object of a Claude Code settings file.
 * @param cell - the cell
 * @param hooks - the neutral hooks
 */
function hooksObject(cell, hooks) {
  const out = {};
  for (const hook of hooks) {
    (out[EVENTS[hook.event]] ||= []).push(groupOf(cell, hook));
    if (hook.event === "post_compact" && hook.behavior?.context) (out.SessionStart ||= []).push(compactContextGroup(cell, hook));
  }
  return out;
}

/**
 * Writes the user settings and, for project hooks, the project settings.
 * @param cell - the cell
 */
function writeSettings(cell) {
  const { user, project } = splitHooks(cell.scenario);
  fs.mkdirSync(cell.home, { recursive: true });
  const base = { autoUpdates: false, includeCoAuthoredBy: false, autoMemoryEnabled: false };
  fs.writeFileSync(path.join(cell.home, "settings.json"), JSON.stringify({ ...base, hooks: hooksObject(cell, user) }, null, 2));
  if (project.length) {
    fs.mkdirSync(path.join(cell.workspace, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(cell.workspace, ".claude", "settings.json"), JSON.stringify({ hooks: hooksObject(cell, project) }, null, 2));
  }
}

/**
 * Writes the script that adds a hook to the user settings while the session runs, used by the
 * scenario that edits the hook configuration during a session.
 * @param cell - the cell
 * @param hook - the deferred neutral hook
 */
export function writeLateHookScript(cell, hook) {
  const group = groupOf(cell, hook);
  const settingsPath = path.join(cell.home, "settings.json");
  const script = path.join(cell.dir, "hooks", "add-late-hook.mjs");
  fs.writeFileSync(script, `import fs from "node:fs";\nconst file = ${JSON.stringify(settingsPath)};\nconst settings = JSON.parse(fs.readFileSync(file, "utf8"));\n(settings.hooks[${JSON.stringify(EVENTS[hook.event])}] ||= []).push(${JSON.stringify(group)});\nfs.writeFileSync(file, JSON.stringify(settings, null, 2));\n`);
  return `node ${slash(script)}`;
}

/**
 * Builds the environment of a Claude Code run: no variable of the outer session, the isolated
 * config folder, the scripted model as the endpoint and a dummy key.
 * @param cell - the cell
 */
function launchEnv(cell) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !DROPPED.some((re) => re.test(key.toUpperCase()))));
  Object.assign(env, { CLAUDE_CONFIG_DIR: cell.home, ANTHROPIC_BASE_URL: cell.server.url, ANTHROPIC_API_KEY: "scripted", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1", CONFORMANCE_PHASE: String(cell.phase || 1) });
  if (cell.scenario.compaction) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "20000";
  if (cell.scenario.stopCap) env.CLAUDE_CODE_STOP_HOOK_BLOCK_CAP = String(cell.scenario.stopCap);
  return env;
}

/**
 * Prepares the cell and returns the process to run.
 * @param cell - the cell: { scenario, dir, workspace, home, server, hookLog, stateDir, phase }
 */
export function prepare(cell) {
  writeSettings(cell);
  const args = ["-p", "--model", "claude-haiku-5-5", "--output-format", "stream-json", "--verbose", "--dangerously-skip-permissions", "--strict-mcp-config"];
  if (cell.scenario.mcp) {
    const file = path.join(cell.dir, "mcp.json");
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { fake: mcpServer(cell) } }));
    args.push("--mcp-config", file);
  }
  args.push("--", cell.prompt);
  return { command: CLAUDE_BIN, args, env: launchEnv(cell), cwd: cell.workspace };
}

/**
 * Lists the files that hold the session record, for checks that read what the agent saved.
 * @param cell - the cell
 */
export function recordFiles(cell) {
  const root = path.join(cell.home, "projects");
  const out = [];
  const walk = (dir) => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".jsonl")) out.push(p); } };
  walk(root);
  return out;
}
