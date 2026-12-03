// The pi side of the conformance hooks: a pi extension that does what a person who wants command
// hooks in pi would write. pi has no command hooks, so each neutral hook becomes a handler on the pi
// event the pi extension reference documents for it. A one shot hook runs `hook.mjs` through
// `pi.exec` (pi.exec has no stdin, so the event JSON goes in a file). A persistent hook runs in
// the pi process as a function, which is pi's form of a hook with no process cost. The extension
// reports a hook failure on stderr and as a session entry, and caps a stop hook at three blocks,
// because the pi reference says a continuation must be guarded against loops.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { act } from "./behavior.mjs";
import { snapshotFolder, changedBetween } from "./files.mjs";
import { matchesAnyGlob } from "./glob.mjs";

const HOOK_PROGRAM = path.join(path.dirname(fileURLToPath(import.meta.url)), "hook.mjs");
const ANSWER_FIELDS = new Set(["decision", "reason", "context", "updated_input", "updated_output", "message", "end_session"]);
const STOP_CAP = 3;
const TEXT_LIMIT = 4000;
let spillCount = 0;

/**
 * Appends one line to a hook's log.
 * @param hook - the hook config
 * @param input - the event input
 * @param extra - more fields for the line
 */
function logRun(hook, input, extra) {
  fs.mkdirSync(path.dirname(hook.spec.log), { recursive: true });
  const line = { kind: "run", hook: hook.name, event: hook.event, input, pid: process.pid, t: Date.now(), phase: process.env.CONFORMANCE_PHASE || "1", acted: true, ...extra };
  fs.appendFileSync(hook.spec.log, `${JSON.stringify(line)}\n`);
}

/**
 * Reports a hook failure where a person can see it: on stderr and as an entry in the session.
 * @param pi - the extension API
 * @param hook - the hook config
 * @param problem - what went wrong
 */
function reportProblem(pi, hook, problem) {
  console.error(`[hook error] hook "${hook.name}" (${hook.event}): ${problem}`);
  try { pi.appendEntry("hook_error", { hook: hook.name, event: hook.event, problem }); } catch { /* no session yet */ }
}

/**
 * Parses stdout the way the hook contract says: one JSON object, or text with a JSON last line.
 * @param stdout - the hook's stdout
 */
function parseAnswer(stdout) {
  const text = stdout.trim();
  if (!text) return { answer: null, warning: "" };
  try { const value = JSON.parse(text); if (value && typeof value === "object") return { answer: value, warning: "" }; } catch { /* not one object */ }
  const last = text.split("\n").pop();
  try { const value = JSON.parse(last); if (value && typeof value === "object") return { answer: value, warning: "text came before the JSON answer" }; } catch { /* plain text */ }
  return { answer: null, warning: "", plainText: text };
}

/**
 * Turns the result of one run of a hook program into { answer, problem }.
 * @param result - { stdout, stderr, code, killed }
 */
function interpretResult(result) {
  if (result.killed) return { problem: "the hook timed out" };
  if (result.code === 2) return { answer: { decision: "block", reason: result.stderr.trim() || "blocked by a hook" } };
  if (result.code !== 0) return { problem: `the hook exited with code ${result.code}: ${result.stderr.trim()}` };
  if (result.stdout.includes("�")) return { problem: "the hook printed output that is not valid UTF-8" };
  const parsed = parseAnswer(result.stdout);
  const unknown = parsed.answer ? Object.keys(parsed.answer).filter((key) => !ANSWER_FIELDS.has(key)) : [];
  const warnings = [parsed.warning, unknown.length ? `unknown field ${unknown.join(", ")} was ignored` : ""].filter(Boolean);
  return { answer: parsed.answer, plainText: parsed.plainText, problem: warnings.join("; ") };
}

/**
 * Runs one hook for one event input and returns { answer, plainText, problem }.
 * @param pi - the extension API
 * @param hook - the hook config
 * @param input - the event input
 * @param ctx - the extension context
 */
async function runHook(pi, hook, input, ctx) {
  if (hook.persistent) return runInProcess(hook, input, ctx);
  const inputFile = path.join(os.tmpdir(), `hook-input-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.json`);
  fs.writeFileSync(inputFile, JSON.stringify(input));
  const argv = hook.run ? [...hook.run, "--input-file", inputFile] : [process.execPath, HOOK_PROGRAM, "--spec", hook.specPath, "--form", "pi", "--input-file", inputFile];
  const result = await pi.exec(argv[0], argv.slice(1), { timeout: (hook.timeout || 60) * 1000, cwd: ctx.cwd }).catch((error) => ({ stdout: "", stderr: String(error?.message || error), code: 127, killed: false, spawnFailed: true }));
  try { fs.unlinkSync(inputFile); } catch { /* already gone */ }
  if (result.spawnFailed) return { problem: `the hook command could not start: ${result.stderr}` };
  return interpretResult(result);
}

/**
 * Runs a persistent hook as a function in the pi process.
 * @param hook - the hook config
 * @param input - the event input
 * @param ctx - the extension context
 */
function runInProcess(hook, input, ctx) {
  logRun(hook, input, {});
  const outcome = act(hook.spec.behavior || {}, input, { name: hook.name, stateDir: hook.spec.state, cwd: ctx.cwd });
  if (outcome.exit === 2) return { answer: { decision: "block", reason: outcome.stderr } };
  if (outcome.exit) return { problem: `the hook exited with code ${outcome.exit}: ${outcome.stderr}` };
  return { answer: outcome.answer };
}

/**
 * Tells whether a hook's matcher accepts an event.
 * @param hook - the hook config
 * @param input - the event input, with tool_name and tool_input for tool events
 * @param changed - the files the tool call changed, or null
 */
function matches(hook, input, changed) {
  const m = hook.matcher || {};
  if (m.tool && !(input.tool_name === m.tool || (m.tool.includes("*") && new RegExp(`^${m.tool.replace(/\*/g, ".*")}$`).test(input.tool_name || "")))) return false;
  if (m.command && !(input.tool_name === "bash" && new RegExp(m.command).test(input.tool_input?.command || ""))) return false;
  if (m.paths && !(changed || []).some((file) => matchesAnyGlob(file, m.paths))) return false;
  return true;
}

/**
 * Collects the answers of every matching hook of an event. Hooks that are not `background` run
 * together and are all waited for.
 * @param pi - the extension API
 * @param state - the shared extension state
 * @param event - the neutral event name
 * @param input - the event input
 * @param ctx - the extension context
 * @param changed - the files the tool call changed, or null
 */
async function runEvent(pi, state, event, input, ctx, changed) {
  const chosen = state.hooks.filter((hook) => hook.event === event && matches(hook, input, changed));
  const full = { hook_event_name: input.hook_event_name, session_id: state.sessionId, cwd: ctx.cwd, project_dir: ctx.cwd, permission_mode: "bypassPermissions", ...input };
  const runs = chosen.map(async (hook) => {
    if (hook.background) { runHook(pi, hook, full, ctx).catch(() => {}); return { hook }; }
    const outcome = await runHook(pi, hook, full, ctx);
    if (outcome.problem) reportProblem(pi, hook, outcome.problem);
    return { hook, ...outcome };
  });
  return Promise.all(runs);
}

/**
 * Cuts text over the limit the way Umbra does: the head and the tail are kept, a note in the middle
 * says how much was left out, and the whole text is saved in a file the note names.
 * @param text - the hook text
 * @param limit - the most characters kept
 */
function cutLongText(text, limit) {
  if (text.length <= limit) return text;
  const file = path.join(os.tmpdir(), `pi-hook-output-${process.pid}-${(spillCount += 1)}.txt`);
  let note = `\n[${text.length - limit} characters of hook output were left out here, and the whole output could not be saved.]\n`;
  try { fs.writeFileSync(file, text); note = `\n[${text.length - limit} characters of hook output were left out here. The whole output is in this file:]\n${file}\n`; } catch { /* the note says it could not be saved */ }
  const half = Math.floor(limit / 2);
  return `${text.slice(0, half)}${note}${text.slice(text.length - (limit - half))}`;
}

/**
 * Joins the context text of several hook answers and cuts it to the text limit.
 * @param results - the results of runEvent
 */
function joinedContext(results) {
  return cutLongText(results.map((r) => r.answer?.context || (r.answer ? "" : r.plainText || "")).filter(Boolean).join("\n"), TEXT_LIMIT);
}

/**
 * Records the size and modified time of files, to see later whether a hook rewrote them.
 * @param cwd - the project folder
 * @param files - the files relative to it
 */
function stampFiles(cwd, files) {
  return files.map((file) => { try { const s = fs.statSync(path.join(cwd, file)); return [file, `${s.size}:${s.mtimeMs}`]; } catch { return [file, null]; } });
}

/**
 * Builds the note for the model when post hooks changed a file the tool call had touched, as
 * Umbra's note does. Returns an empty string when no file changed.
 * @param cwd - the project folder
 * @param before - what stampFiles returned before the hooks ran
 */
function hookChangeNote(cwd, before) {
  const now = new Map(stampFiles(cwd, before.map(([file]) => file)));
  const changed = before.filter(([file, stamp]) => now.get(file) !== stamp).map(([file]) => file);
  return changed.length ? `After this call a hook changed ${changed.join(", ")}. The file now differs from what the call wrote; read it again before editing it.` : "";
}

/**
 * Finds the blocking answer of a list of results, if any.
 * @param results - the results of runEvent
 */
function firstBlock(results) {
  const hit = results.find((r) => r.answer && (r.answer.decision === "block" || r.answer.decision === "deny"));
  return hit ? hit.answer.reason || "blocked by a hook" : null;
}

/**
 * Returns the text of a tool result's content blocks.
 * @param content - the content blocks
 */
function textOf(content) {
  return (content || []).filter((block) => block.type === "text").map((block) => block.text).join("\n");
}

/**
 * Replaces the fields of a tool input in place, which is how pi patches arguments.
 * @param input - the tool input to change
 * @param replacement - the new fields
 */
function patchInput(input, replacement) {
  for (const key of Object.keys(input)) delete input[key];
  Object.assign(input, replacement);
}

/**
 * Registers the handlers for the session and prompt events.
 * @param pi - the extension API
 * @param state - the shared extension state
 */
function registerSessionHandlers(pi, state) {
  pi.on("session_start", async (event, ctx) => {
    state.sessionId = ctx.sessionManager?.getSessionId?.() || `pi-${process.pid}`;
    state.snapshot = snapshotFolder(ctx.cwd);
    const results = await runEvent(pi, state, "session_start", { hook_event_name: "SessionStart", source: event.reason === "startup" ? "startup" : event.reason }, ctx, null);
    state.pending.push(joinedContext(results));
  });
  pi.on("input", async (event, ctx) => {
    state.turnChanged = false;
    state.stopBlocks = 0;
    state.lastFeedback = null;
    const results = await runEvent(pi, state, "user_prompt_submit", { hook_event_name: "UserPromptSubmit", prompt: event.text }, ctx, null);
    state.pending.push(joinedContext(results));
    return firstBlock(results) ? { action: "handled" } : { action: "continue" };
  });
  pi.on("before_agent_start", async () => {
    const text = state.pending.splice(0).filter(Boolean).join("\n");
    return text ? { message: { customType: "hook-context", content: text, display: false } } : undefined;
  });
  pi.on("session_shutdown", async (event, ctx) => { await runEvent(pi, state, "session_end", { hook_event_name: "SessionEnd", reason: "exit" }, ctx, null); });
  pi.on("ui_prompt_start", async (event, ctx) => { await runEvent(pi, state, "notification", { hook_event_name: "Notification", kind: event.kind, message: event.title || "" }, ctx, null); });
}

/**
 * Registers the handlers for tool calls and tool results.
 * @param pi - the extension API
 * @param state - the shared extension state
 */
function registerToolHandlers(pi, state) {
  pi.on("tool_call", async (event, ctx) => {
    const input = { hook_event_name: "PreToolUse", tool_name: event.toolName, tool_input: { ...event.input }, tool_use_id: event.toolCallId };
    const results = await runEvent(pi, state, "pre_tool_use", input, ctx, null);
    const reason = results.find((r) => r.answer?.decision === "deny" || r.answer?.decision === "block")?.answer.reason;
    if (reason !== undefined) return { block: true, reason: reason || "denied by a hook" };
    const replaced = results.find((r) => r.answer?.updated_input);
    if (replaced) patchInput(event.input, toolArgs(event.toolName, replaced.answer.updated_input));
    const context = joinedContext(results);
    if (context) state.toolContext.set(event.toolCallId, context);
    return undefined;
  });
  pi.on("tool_result", async (event, ctx) => {
    const after = snapshotFolder(ctx.cwd);
    const changed = changedBetween(state.snapshot, after);
    state.snapshot = after;
    state.turnChanged = state.turnChanged || changed.length > 0;
    const response = { output: textOf(event.content), returncode: event.isError ? 1 : 0, changed_files: changed.map((f) => path.join(ctx.cwd, f)), timed_out: false };
    const input = { hook_event_name: "PostToolUse", tool_name: event.toolName, tool_input: event.input, tool_use_id: event.toolCallId, tool_response: response };
    const stamps = stampFiles(ctx.cwd, changed);
    const results = await runEvent(pi, state, "post_tool_use", input, ctx, changed);
    return toolResultPatch(event, results, [state.toolContext.get(event.toolCallId), hookChangeNote(ctx.cwd, stamps)]);
  });
}

/**
 * Turns a neutral replacement input into pi's argument names for a tool.
 * @param tool - the pi tool name
 * @param input - the neutral replacement: { command } or { path, old_text, new_text }
 */
function toolArgs(tool, input) {
  if (tool === "edit") return { path: input.path, edits: [{ oldText: input.old_text, newText: input.new_text }] };
  return input;
}

/**
 * Copies a structured value with every string in it replaced by one text, so data the hook meant to
 * hide is not left in `structuredContent` after `content` was replaced.
 * @param value - the original structured value
 * @param text - the replacement text
 */
function redactStrings(value, text) {
  if (typeof value === "string") return text;
  if (Array.isArray(value)) return value.map((item) => redactStrings(item, text));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactStrings(item, text)]));
  return value;
}

/**
 * Builds the change a tool_result handler returns from the post hooks' answers. When a hook replaces
 * the output, the patch also replaces `structuredContent`, because the pi extension reference says a
 * handler that redacts `content` must replace `structuredContent` too or the old data is kept.
 * @param event - the tool_result event
 * @param results - the results of runEvent
 * @param earlierTexts - texts to add first: context a pre hook of the same call added, and the note that a hook changed a file
 */
function toolResultPatch(event, results, earlierTexts) {
  const replaced = results.find((r) => r.answer?.updated_output !== undefined);
  const extra = [...earlierTexts, joinedContext(results), firstBlock(results)].filter(Boolean).join("\n");
  if (!replaced && !extra) return undefined;
  const base = replaced ? [{ type: "text", text: replaced.answer.updated_output }] : event.content;
  const patch = { content: extra ? [...base, { type: "text", text: extra }] : base };
  if (replaced && event.structuredContent !== undefined) patch.structuredContent = redactStrings(event.structuredContent, replaced.answer.updated_output);
  return patch;
}

/**
 * Registers the stop hooks on pi's `agent_before_settle`, with a cap on how many times in a row they
 * may hold the run open and an end to the loop when the same feedback comes twice.
 * @param pi - the extension API
 * @param state - the shared extension state
 */
function registerStopHandler(pi, state) {
  pi.on("agent_before_settle", async (event, ctx) => {
    const turnChanged = state.turnChanged;
    const candidates = state.hooks.filter((h) => h.event === "stop" && (!h.whenChanged || turnChanged));
    if (!candidates.length) return undefined;
    const input = { hook_event_name: "Stop", stop_hook_active: state.stopBlocks > 0, blocks_so_far: state.stopBlocks, changed_files: [], last_assistant_message: "" };
    const results = await runEvent(pi, { ...state, hooks: candidates }, "stop", input, ctx, null);
    const reason = firstBlock(results);
    if (reason === null || state.stopBlocks >= STOP_CAP || reason === state.lastFeedback) return undefined;
    state.stopBlocks += 1;
    state.lastFeedback = reason;
    return { continue: true, entries: [{ type: "custom_message", customType: "stop-hook", content: reason, display: true }] };
  });
}

/**
 * Registers the compaction handlers.
 * @param pi - the extension API
 * @param state - the shared extension state
 */
function registerCompactHandlers(pi, state) {
  pi.on("session_before_compact", async (event, ctx) => {
    const results = await runEvent(pi, state, "pre_compact", { hook_event_name: "PreCompact", trigger: event.reason === "manual" ? "manual" : "auto" }, ctx, null);
    return firstBlock(results) !== null ? { cancel: true } : undefined;
  });
  pi.on("session_compact", async (event, ctx) => {
    const results = await runEvent(pi, state, "post_compact", { hook_event_name: "PostCompact", trigger: event.reason === "manual" ? "manual" : "auto" }, ctx, null);
    const text = joinedContext(results);
    if (text) state.afterCompact.push(text);
  });
  pi.on("context", async (event) => {
    const text = state.afterCompact.splice(0).join("\n");
    if (!text) return undefined;
    return { messages: [...event.messages, { role: "user", content: [{ type: "text", text }], timestamp: Date.now() }] };
  });
}

/**
 * Installs the hooks from a config file into a pi extension API.
 * @param pi - the extension API
 * @param configPath - the JSON file holding { hooks: [...] }
 */
export function install(pi, configPath) {
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const state = { hooks: config.hooks, pending: [], afterCompact: [], sessionId: "", snapshot: {}, toolContext: new Map(), stopBlocks: 0, lastFeedback: null, turnChanged: false };
  registerSessionHandlers(pi, state);
  registerToolHandlers(pi, state);
  registerStopHandler(pi, state);
  registerCompactHandlers(pi, state);
}
