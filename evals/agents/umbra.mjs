// Adapter for Umbra: writes the isolated home, builds the command line, and reads the trajectory.

import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { readJson, readJsonl } from "../src/utils/files.mjs";
import { umbraHookLines } from "../hooks/tier/tierHooks.mjs";
import { IS_ANTHROPIC, UMBRA_COMPACT_WINDOW } from "../src/utils/config.mjs";
import { readAccessToken, cleanChildEnv } from "../src/utils/anthropicAuth.mjs";

export const name = "umbra";
const PROVIDER = "evalproxy";
export const UMBRA_BIN = process.env.UMBRA_BIN || "umbra";
// The start of the tool result Umbra's plan guard sends when it refuses a command while planning.
const PLAN_GUARD_PATTERN = /Refused while planning\./;
const FORMAT_ERROR_PATTERNS = [/Error parsing tool call arguments/, /Missing 'command' argument/, /Unknown tool '/];

/**
 * Returns the top level config lines an experiment arm sets, from `UMBRA_EVAL_CONFIG` (TOML
 * lines separated by `;`, for example `edit_tool = true; finish_check = false`). The run records
 * them in run.json, so a run says which arm it measured.
 */
export function armSettings() {
  const lines = (process.env.UMBRA_EVAL_CONFIG || "").split(";").map((line) => line.trim()).filter(Boolean);
  return process.env.UMBRA_EVAL_SYSTEM_LINE ? [...lines, systemTemplateLine(process.env.UMBRA_EVAL_SYSTEM_LINE)] : lines;
}

/**
 * The config line of the second control arm of the sub agents comparison
 * (tasks/umbra-sub-agents-tdd.md, section 8.3): the built in system template of this checkout with
 * one more line at its end, set as `templates.system`. The template is read from
 * src/templates/system.jinja, so the binary under test must be built from the same commit.
 * @param line - the line to add
 */
function systemTemplateLine(line) {
  const template = fs.readFileSync(new URL("../../src/templates/system.jinja", import.meta.url), "utf8").replace(/\n+$/, "");
  return `templates.system = '''${template}\n\n${line}\n'''`;
}

/**
 * Returns the lines an experiment arm puts inside the eval provider's table, from
 * `UMBRA_EVAL_PROVIDER_CONFIG` (TOML lines separated by `;`, for example `thinking = "off"`).
 * Provider settings such as `thinking` cannot be given as top level dotted keys, because the
 * provider table is defined after them. When the variable is not set, the eval's own provider
 * settings for this server are used (`PROVIDER_DEFAULTS`); set it to an empty string for none.
 * On the Anthropic API (task-3017) the default is none.
 */
export function armProviderSettings() {
  const value = process.env.UMBRA_EVAL_PROVIDER_CONFIG ?? (IS_ANTHROPIC ? "" : PROVIDER_DEFAULTS.join(";"));
  return value.split(";").map((line) => line.trim()).filter(Boolean);
}

/** The eval's provider settings for the NInfer server: the reasoning budget kept in E33. */
const PROVIDER_DEFAULTS = ["reasoning_budget = 8000"];

/**
 * Writes `<home>/.umbra/config.toml` with a provider that points at the measuring proxy.
 * The built in `local` provider points at port 8080, so the base URL is set explicitly.
 * On the Anthropic API a task with a window compacts at `UMBRA_COMPACT_WINDOW`, or at the task's
 * `anthropicWindow` when it sets one.
 * @param input - the AdapterInput
 */
export function writeHomeConfig(input) {
  const dir = path.join(input.homeDir, ".umbra");
  fs.mkdirSync(dir, { recursive: true });
  const windowLine = IS_ANTHROPIC && input.contextWindow ? [`compaction.context_window = ${input.anthropicWindow || UMBRA_COMPACT_WINDOW}`] : [];
  const toml = [`model = "${PROVIDER}/${input.model}"`, ...windowLine, ...guardLine(), ...armSettings(), ...(input.memoryLines || []), "", `[providers.${PROVIDER}]`, ...(IS_ANTHROPIC ? anthropicProviderLines(input) : [`kind = "openai"`, `base_url = "${input.proxyBaseUrl}/v1"`, ...armProviderSettings()]), "", ...(input.hooks ? umbraHookLines(input.hooks) : []), ""].join("\n");
  fs.writeFileSync(path.join(dir, "config.toml"), toml);
}

/**
 * Returns the workspace guard line the eval sets unless the arm sets the guard itself. Umbra's
 * default became `off` in task-3432, and the eval keeps `block` so a cell cannot read the
 * verifiers or the solutions outside its workspace, as every earlier run measured.
 */
function guardLine() {
  return armSettings().some((line) => line.includes("workspace_guard")) ? [] : [`environment.workspace_guard = "block"`];
}

/**
 * Returns the eval provider's lines on the Anthropic API (task-3017): the Anthropic kind, the
 * proxy as the base URL (Umbra adds `/v1/messages`), the Claude Code login handed over as
 * `ANTHROPIC_AUTH_TOKEN`. On a task with a context window the top level
 * `compaction.context_window` is set to `UMBRA_COMPACT_WINDOW`, so Umbra compacts at the prompt size
 * Claude Code compacts at (the Anthropic provider reads its window from a built in table). `UMBRA_EVAL_PROVIDER_CONFIG` adds lines; the local server's defaults are not used.
 * @param input - the AdapterInput
 */
function anthropicProviderLines(input) {
  return [`kind = "anthropic"`, `base_url = "${input.proxyBaseUrl}"`, ...armProviderSettings()];
}

/**
 * Puts the folder of the binary under test first on PATH, so an `umbra` the model runs from a
 * command inside a cell is that build and not the one installed on the machine (task-3130: a cell
 * ran the installed 0.11.0 that way, decision from task-3134). With UMBRA_BIN unset, PATH is kept.
 * @param env - the environment to change
 */
function withBinaryOnPath(env) {
  if (!process.env.UMBRA_BIN) return env;
  const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH") || "PATH";
  return { ...env, [key]: [path.dirname(path.resolve(UMBRA_BIN)), env[key] || ""].join(path.delimiter) };
}

/**
 * Returns the environment of one Umbra phase. On the Anthropic API the outer Claude Code
 * session's variables are removed and the access token is set.
 */
function launchEnv() {
  const base = { UMBRA_BANNER: "0", UMBRA_STATUS_BAR: "0", UMBRA_FULLSCREEN: "0", UMBRA_EVAL: "1", UMBRA_TELEMETRY: "off" };
  if (!IS_ANTHROPIC) return withBinaryOnPath({ ...process.env, ...base });
  return withBinaryOnPath({ ...cleanChildEnv(), ...base, ANTHROPIC_AUTH_TOKEN: readAccessToken() });
}

let noHooksFlag = null;

/**
 * Tells whether the Umbra binary under test has the `--no-hooks` flag. A build from before the hooks
 * feature does not have it and refuses a flag it does not know, so the flag is passed only when
 * `--help` lists it. The answer is read once.
 */
export function umbraHasNoHooksFlag() {
  if (noHooksFlag === null) noHooksFlag = (spawnSync(UMBRA_BIN, ["--help"], { encoding: "utf8", windowsHide: true }).stdout || "").includes("--no-hooks");
  return noHooksFlag;
}

/**
 * Builds the command, arguments and environment for one Umbra phase. Every run passes `--no-hooks`
 * unless it is a hooks arm (`input.hooksOn`), so no hook reaches the numbers of the other tiers.
 * @param input - the AdapterInput
 */
export function buildLaunch(input) {
  writeHomeConfig(input);
  // Umbra runs with its default storage, as a person runs it: no -o, so the session is saved where
  // Umbra saves it and every byte it writes counts toward the session store (task-2643, advice
  // from task-2682). After the phase the adapter writes a copy with `umbra export`.
  const trajectoryPath = path.join(input.phaseDir, "trajectory.json");
  const args = ["-m", `${PROVIDER}/${input.model}`, "--yolo", "--quiet", "--no-fullscreen", "--no-status-bar", "--exit-immediately", "--no-mcp", "--no-skills", "--no-instructions", "--step-limit", String(input.stepLimit), "--cwd", input.workspaceDir];
  if (!input.hooksOn && umbraHasNoHooksFlag()) args.push("--no-hooks");
  if (input.resume) args.push("--resume", input.resume.sessionRef);
  if (input.resume?.mode === "branch") args.push("--at", String(branchIndex(input.resume)), "--fork");
  if (input.resume?.mode === "fork") args.push("--fork");
  // The planning phase of the approve arm (task-3158): Umbra plans, saves the plan and exits. The
  // next phase resumes the session, and its message approves the plan.
  if (input.planPhase === "approve") args.push("--plan-only");
  args.push("-t", input.prompt);
  const env = { ...launchEnv(), UMBRA_HOME_OVERRIDE: input.homeDir, ...(input.extraEnv || {}) };
  return { command: UMBRA_BIN, args, env, cwd: input.workspaceDir, artifacts: { trajectoryPath, homeDir: input.homeDir, startedAt: Date.now(), hooksOn: Boolean(input.hooksOn) } };
}

/**
 * Reads the newest record of a phase's session: the trajectory JSON, or the journal Umbra 0.6.3
 * and later append after every step when it is newer (a run killed in the middle of a turn
 * leaves only the journal current), the way Umbra itself picks on resume.
 * @param file - the trajectory path
 * @param journal - the journal path next to it
 */
function newestRecord(file, journal) {
  const mtime = (p) => (fs.existsSync(p) ? fs.statSync(p).mtimeMs : -1);
  if (mtime(journal) >= 0 && mtime(journal) >= mtime(file)) return loadJournal(journal);
  return readJson(file);
}

/**
 * Rebuilds a trajectory from an Umbra session journal, skipping a line cut off by a kill.
 * @param journal - the journal path
 */
function loadJournal(journal) {
  const info = {};
  let messages = [];
  for (const line of fs.readFileSync(journal, "utf8").split("\n")) {
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (record.t === "start") Object.assign(info, { config: record.config, umbra_version: record.umbra_version });
    else if (record.t === "msg") messages.push(record.m);
    else if (record.t === "truncate") messages = messages.slice(0, record.len);
    else if (record.t === "info") for (const [key, value] of Object.entries(record)) if (key !== "t") info[key] = value;
  }
  return { info, messages };
}

/**
 * Returns the number of messages a branch keeps: every message before the user message that
 * sent `beforePrompt`, read from the trajectory of the phase being branched.
 * @param resume - the resume target, with fromResult and beforePrompt
 */
function branchIndex(resume) {
  const file = resume.fromResult?.trajectoryPath;
  const journal = file ? file.replace(/\.json$/, ".journal.jsonl") : null;
  const messages = file && (fs.existsSync(file) || fs.existsSync(journal)) ? newestRecord(file, journal).messages || [] : [];
  const index = messages.findIndex((m) => m.role === "user" && (m.extra?.user_text ?? m.content) === resume.beforePrompt);
  return index < 0 ? messages.length : index;
}

/**
 * Returns the session index entry the phase wrote: the entry under `<home>/.umbra/sessions`
 * updated last, at or after the phase started. A new session and a resumed one both update their
 * entry at the start and at the end of a turn.
 * @param homeDir - the isolated home
 * @param startedAt - when the phase was launched, in ms
 */
function phaseSession(homeDir, startedAt) {
  const dir = path.join(homeDir, ".umbra", "sessions");
  if (!fs.existsSync(dir)) return null;
  const entries = fs.readdirSync(dir).filter((name) => name.endsWith(".json")).map((name) => readJson(path.join(dir, name), null)).filter(Boolean);
  const touched = entries.filter((entry) => (entry.updated_at || 0) * 1000 >= startedAt - 1000);
  touched.sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0));
  return touched[0] || null;
}

/**
 * Writes the phase's session as trajectory JSON with `umbra export`, in a process of its own so
 * its writes are not counted as the agent's. A binary from before `umbra export` (task-2643, E17)
 * writes the trajectory JSON itself, and the copy is taken from that file.
 * @param session - the session index entry
 * @param out - where to write the JSON
 */
function exportSession(session, out) {
  const exported = spawnSync(UMBRA_BIN, ["export", session.journal || session.trajectory, "-o", out], { encoding: "utf8", windowsHide: true, env: { ...process.env, UMBRA_BANNER: "0", UMBRA_EVAL: "1", UMBRA_TELEMETRY: "off" } });
  if (exported.status === 0 && fs.existsSync(out)) return;
  if (session.trajectory && fs.existsSync(session.trajectory)) fs.copyFileSync(session.trajectory, out);
}

/**
 * Returns the file Umbra resumes a session from: the journal when the session index names one,
 * otherwise the trajectory.
 * @param homeDir - the isolated home
 * @param sessionRef - the session id
 */
export function sessionStoreFile(homeDir, sessionRef) {
  const entry = readJson(path.join(homeDir, ".umbra", "sessions", `${sessionRef}.json`), null);
  if (!entry) return null;
  return entry.journal || entry.trajectory || null;
}

/**
 * Reads the trajectory a phase wrote: session id, exit status, malformed tool calls,
 * compactions, and whether the file parses.
 * @param launch - the object buildLaunch returned
 */
export function readArtifacts(launch) {
  const file = launch.artifacts.trajectoryPath;
  const session = phaseSession(launch.artifacts.homeDir, launch.artifacts.startedAt);
  const journal = session?.journal || file.replace(/\.json$/, ".journal.jsonl");
  if (session) exportSession(session, file);
  if (!fs.existsSync(file) && !fs.existsSync(journal)) return { sessionRef: null, sessionValid: false, sessionDetail: "no trajectory written", malformedToolCalls: 0, agentExitStatus: null, toolCalls: 0, compactions: 0 };
  let trajectory;
  try { trajectory = newestRecord(file, journal); } catch (error) {
    return { sessionRef: null, sessionValid: false, sessionDetail: `trajectory does not parse: ${error.message}`, malformedToolCalls: 0, agentExitStatus: null, toolCalls: 0, compactions: 0 };
  }
  const messages = trajectory.messages || [];
  const userTexts = messages.filter((m) => m.role === "user").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)));
  return {
    sessionRef: trajectory.info?.session?.id || null,
    sessionValid: Array.isArray(trajectory.messages),
    sessionDetail: "",
    malformedToolCalls: userTexts.filter((text) => FORMAT_ERROR_PATTERNS.some((re) => re.test(text))).length,
    agentExitStatus: trajectory.info?.exit_status || null,
    toolCalls: messages.filter((m) => m.role === "tool").length,
    planGuardRefusals: messages.filter((m) => m.role === "tool" && PLAN_GUARD_PATTERN.test(typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? ""))).length,
    compactions: (trajectory.info?.compactions || []).length,
    messageCount: messages.length,
    trajectoryPath: file,
    agentVersion: trajectory.info?.umbra_version || null,
    memoryStats: trajectory.info?.memory || null,
    ...(launch.artifacts.hooksOn ? countUmbraHookRuns(launch.artifacts.homeDir, trajectory.info?.session?.id, launch.artifacts.startedAt) : {}),
  };
}

/**
 * Lists the hook record files (`<session>.traj.hooks.jsonl`) under a folder.
 * @param dir - the folder to search
 */
function hookRecordFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return hookRecordFiles(full);
    return entry.name.endsWith(".hooks.jsonl") ? [full] : [];
  });
}

/**
 * Counts the hook runs Umbra recorded for a phase: the records of the session's hook file that were
 * written after the phase started, and how many of them failed or blocked.
 * @param homeDir - the isolated home
 * @param sessionId - the session id, or undefined
 * @param startedAt - when the phase was launched, in ms
 */
function countUmbraHookRuns(homeDir, sessionId, startedAt) {
  const files = hookRecordFiles(path.join(homeDir, ".umbra")).filter((file) => !sessionId || path.basename(file).startsWith(sessionId));
  const rows = files.flatMap((file) => readJsonl(file)).filter((row) => (row.at || 0) * 1000 >= startedAt - 1000);
  return { hookRuns: rows.length, hookFailures: rows.filter((r) => r.error).length, hookBlocks: rows.filter((r) => r.exit_code === 2).length };
}
