// Adapter for Claude Code (task-3017): writes the isolated config folder, builds the command line,
// and reads the stream JSON events and the session file.

import fs from "node:fs";
import path from "node:path";
import { readJsonl, writeJson } from "../src/utils/files.mjs";
import { readAccessToken, cleanChildEnv } from "../src/utils/anthropicAuth.mjs";
import { CLAUDE_COMPACT_WINDOW } from "../src/utils/config.mjs";
import { claudeHooksObject, wrapperContext } from "../hooks/tier/tierHooks.mjs";
import { HOOK_LOG_NAME, countHookLog } from "../hooks/tier/hookRun.mjs";

export const name = "claudecode";
export const CLAUDE_BIN = process.env.CLAUDE_CODE_BIN || "claude";
// Tool results Claude Code writes when the model called a tool that does not exist or passed
// arguments that fail the tool's schema.
const MALFORMED_PATTERNS = [/InputValidationError/, /No such tool available/, /Error: .{0,40}is not a valid tool/];

/**
 * Writes the isolated CLAUDE_CONFIG_DIR: a settings file that turns off what a person's setup
 * would add (updates, the co author line on commits), so the run measures Claude Code as shipped
 * with no CLAUDE.md, hooks, skills, plugins, memory or MCP servers of the person who runs it.
 * @param input - the AdapterInput
 */
function writeConfigDir(input) {
  fs.mkdirSync(input.homeDir, { recursive: true });
  const base = { autoUpdates: false, includeCoAuthoredBy: false, autoMemoryEnabled: false };
  writeJson(path.join(input.homeDir, "settings.json"), { ...base, ...hookSettings(input) });
}

/**
 * Returns the hook part of the settings file. A run with hooks off sets `disableAllHooks`, so no hook
 * from any settings file loads. A hooks arm gets the task's hooks as settings.json hooks.
 * @param input - the AdapterInput
 */
function hookSettings(input) {
  if (!input.hooksOn) return { disableAllHooks: true };
  return input.hooks ? { hooks: claudeHooksObject(input.hooks, wrapperContext(input)) } : {};
}

/**
 * Builds the environment of one Claude Code phase: the outer session's variables removed, the
 * isolated config folder, the proxy as the API endpoint, the access token, and on a task with a
 * context window the smallest auto compact window Claude Code honors (`CLAUDE_COMPACT_WINDOW`).
 * Sub agents and the opus and sonnet aliases resolve to the run's model, so an `Agent` call that
 * names `"model": "opus"` still runs on the model under test.
 * @param input - the AdapterInput
 */
function launchEnv(input) {
  const env = { ...cleanChildEnv(), CLAUDE_CONFIG_DIR: input.homeDir, ANTHROPIC_BASE_URL: input.proxyBaseUrl, CLAUDE_CODE_OAUTH_TOKEN: readAccessToken(), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" };
  Object.assign(env, { CLAUDE_CODE_SUBAGENT_MODEL: input.model, ANTHROPIC_DEFAULT_OPUS_MODEL: input.model, ANTHROPIC_DEFAULT_SONNET_MODEL: input.model, ANTHROPIC_DEFAULT_HAIKU_MODEL: input.model });
  if (input.contextWindow) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(CLAUDE_COMPACT_WINDOW);
  if (input.hooksOn && input.hooks) env.CLAUDE_CODE_STOP_HOOK_BLOCK_CAP = "3";
  return env;
}

/**
 * Builds the command, arguments and environment for one Claude Code phase. Resume is
 * `--resume <id>`, fork adds `--fork-session`, and a branch also passes `--resume-session-at`
 * with the entry just before the user message the branched phase sent.
 * @param input - the AdapterInput
 */
export function buildLaunch(input) {
  writeConfigDir(input);
  // The planning phase of the approve arm (task-3158) runs in Claude Code's plan mode, which works
  // in print mode: the model reads, writes its plan file under the config folder and ends the turn
  // without editing. The approval phase resumes with permissions skipped as usual.
  const permission = input.planPhase === "approve" ? ["--permission-mode", "plan"] : ["--dangerously-skip-permissions"];
  const args = ["-p", "--model", input.model, "--output-format", "stream-json", "--verbose", ...permission, "--strict-mcp-config"];
  // The arm of the sub agents comparison with Claude Code's sub agent tool turned off
  // (tasks/umbra-sub-agents-tdd.md, section 8.3). The tool is `Agent` in the request and `Task`
  // in the init event of 2.1.347, so both names are given.
  if (process.env.EVAL_CLAUDE_NO_AGENT === "1") args.push("--disallowedTools", "Agent", "Task");
  if (input.resume) args.push("--resume", input.resume.sessionRef);
  if (input.resume?.mode === "branch") args.push("--resume-session-at", branchEntry(input.homeDir, input.resume), "--fork-session");
  if (input.resume?.mode === "fork") args.push("--fork-session");
  args.push("--", input.prompt);
  const artifacts = { eventsPath: path.join(input.phaseDir, "stdout.log"), homeDir: input.homeDir, hookLog: input.hooksOn && input.hooks ? path.join(input.phaseDir, HOOK_LOG_NAME) : null };
  return { command: CLAUDE_BIN, args, env: launchEnv(input), cwd: input.workspaceDir, artifacts };
}

/**
 * Returns the uuid of the session entry a branch keeps last: the parent of the user entry whose
 * text is the prompt the branch must not see.
 * @param homeDir - the CLAUDE_CONFIG_DIR
 * @param resume - the resume target, with sessionRef and beforePrompt
 */
function branchEntry(homeDir, resume) {
  const file = sessionStoreFile(homeDir, resume.sessionRef);
  const entries = file ? readJsonl(file) : [];
  const user = entries.find((e) => e.type === "user" && entryText(e) === resume.beforePrompt);
  if (user?.parentUuid) return user.parentUuid;
  const last = [...entries].reverse().find((e) => e.uuid);
  return last ? last.uuid : "";
}

/**
 * Returns the plain text of a session entry's message.
 * @param entry - one line of a Claude Code session file
 */
function entryText(entry) {
  const content = entry.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return "";
}

/**
 * Returns the session file Claude Code resumes a session from:
 * `<config>/projects/<folder named from the workspace>/<session id>.jsonl`.
 * @param homeDir - the CLAUDE_CONFIG_DIR
 * @param sessionRef - the session id
 */
export function sessionStoreFile(homeDir, sessionRef) {
  const root = path.join(homeDir, "projects");
  if (!sessionRef || !fs.existsSync(root)) return null;
  for (const dir of fs.readdirSync(root)) {
    const file = path.join(root, dir, `${sessionRef}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

/**
 * Checks that every line of a session file is valid JSON.
 * @param file - the session file path, or null
 */
function checkSessionFile(file) {
  if (!file) return { sessionValid: false, sessionDetail: "session file not found" };
  const lines = fs.readFileSync(file, "utf8").split("\n").filter((line) => line.trim());
  const bad = lines.filter((line) => { try { JSON.parse(line); return false; } catch { return true; } });
  return { sessionValid: bad.length === 0 && lines.length > 0, sessionDetail: bad.length ? `${bad.length} lines do not parse` : "", sessionFile: file };
}

/**
 * Returns every tool result block in the stream's user events.
 * @param events - the parsed stream JSON events
 */
function toolResults(events) {
  return events.filter((e) => e.type === "user" && Array.isArray(e.message?.content)).flatMap((e) => e.message.content.filter((b) => b.type === "tool_result"));
}

/**
 * Reads the stream JSON a phase printed: session id, version, tool calls, malformed tool calls,
 * compactions, the final result subtype and the models the result reports, then checks the session file.
 * @param launch - the object buildLaunch returned
 */
export function readArtifacts(launch) {
  const events = readJsonl(launch.artifacts.eventsPath);
  const init = events.find((e) => e.type === "system" && e.subtype === "init");
  const result = [...events].reverse().find((e) => e.type === "result");
  const sessionRef = result?.session_id || [...events].reverse().find((e) => e.session_id)?.session_id || null;
  const results = toolResults(events);
  const resultText = (block) => (typeof block.content === "string" ? block.content : JSON.stringify(block.content ?? ""));
  const malformed = results.filter((b) => b.is_error && MALFORMED_PATTERNS.some((re) => re.test(resultText(b)))).length;
  const compactions = events.filter((e) => e.type === "system" && e.subtype === "compact_boundary").length;
  return {
    sessionRef, ...checkSessionFile(sessionStoreFile(launch.artifacts.homeDir, sessionRef)),
    malformedToolCalls: malformed, agentExitStatus: result?.subtype || null, toolCalls: results.length, compactions,
    agentVersion: init?.claude_code_version || null, agentCostUsd: result?.total_cost_usd ?? null, agentTurns: result?.num_turns ?? null, agentModels: Object.keys(result?.modelUsage || {}),
    ...(launch.artifacts.hookLog ? countHookLog(launch.artifacts.hookLog) : {}),
  };
}
