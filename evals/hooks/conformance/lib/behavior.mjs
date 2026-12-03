// What a conformance hook does when an event reaches it. The behavior comes from the scenario in a
// neutral form. `act` works out the process outcome (exit code, stdout bytes, stderr) and the
// neutral answer, and `renderAnswer` prints that answer in the form an agent expects.

import fs from "node:fs";
import path from "node:path";
import { agentInput, neutralToolName } from "./toolNames.mjs";

const EVENT_NAMES = { pre_tool_use: "PreToolUse", post_tool_use: "PostToolUse", user_prompt_submit: "UserPromptSubmit", session_start: "SessionStart", stop: "Stop", pre_compact: "PreCompact", post_compact: "PostCompact", notification: "Notification", session_end: "SessionEnd" };

/**
 * Returns the Claude Code spelling of an event name.
 * @param event - the neutral event name
 */
export function claudeEventName(event) {
  return EVENT_NAMES[event];
}

/**
 * Counts how many times this hook has run, in a file in the hook's state folder, and returns the
 * new count. Used by hooks that block only the first few times.
 * @param stateDir - the state folder
 * @param name - the hook name
 */
function bumpCounter(stateDir, name) {
  const file = path.join(stateDir, `count-${name}.txt`);
  fs.mkdirSync(stateDir, { recursive: true });
  const next = (fs.existsSync(file) ? Number(fs.readFileSync(file, "utf8")) : 0) + 1;
  fs.writeFileSync(file, String(next));
  return next;
}

/**
 * Rewrites a file the way a formatter does: replaces one text with another.
 * @param spec - { path, from, to } with the path relative to the project
 * @param cwd - the project folder
 */
function formatFile(spec, cwd) {
  const file = path.resolve(cwd, spec.path);
  if (!fs.existsSync(file)) return;
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").split(spec.from).join(spec.to));
}

/**
 * Puts the run number into a reason text where it says `{n}`, so each run can give different feedback.
 * @param reason - the reason text
 * @param count - how many times the hook has run
 */
function withCount(reason, count) {
  return String(reason).replace("{n}", String(count));
}

/**
 * Builds the neutral answer from the fields of a behavior.
 * @param behavior - the neutral behavior
 * @param count - how many times this hook has run
 * @param input - the JSON the hook received. With `respect_stop_hook_active` a stop hook gives no
 * answer (success) when the input says `stop_hook_active`, which is how Claude Code guides a stop hook to end its loop
 */
function buildAnswer(behavior, count, input) {
  const answer = {};
  if (behavior.respect_stop_hook_active && input && input.stop_hook_active === true) return answer;
  const blocking = behavior.block_until_count !== undefined ? count <= behavior.block_until_count : behavior.decision === "block";
  if (behavior.block_until_count !== undefined) { if (blocking) { answer.decision = "block"; answer.reason = withCount(behavior.reason || "blocked by the stop hook", count); } }
  else if (behavior.decision) { answer.decision = behavior.decision; if (behavior.reason !== undefined) answer.reason = withCount(behavior.reason, count); }
  for (const key of ["context", "updated_input", "updated_output", "message", "end_session"]) if (behavior[key] !== undefined) answer[key] = behavior[key];
  if (behavior.context_chars) answer.context = "C".repeat(behavior.context_chars) + (behavior.context || "");
  return answer;
}

/**
 * Works out what a hook does for one event: the process exit code, stdout, stderr, and the neutral
 * answer. Side effects (rewriting a formatted file, counting runs) happen here.
 * @param behavior - the neutral behavior from the scenario
 * @param input - the JSON the hook received
 * @param ctx - { name, stateDir, cwd }
 */
export function act(behavior, input, ctx) {
  const count = bumpCounter(ctx.stateDir, ctx.name);
  if (behavior.format_file) formatFile(behavior.format_file, ctx.cwd);
  if (behavior.exit !== undefined && behavior.exit !== 0) return { exit: behavior.exit, stdout: behavior.stdout_text || "", stderr: behavior.stderr || "", answer: null, count };
  if (behavior.non_utf8) return { exit: 0, stdout: Buffer.from([0xff, 0xfe, 0xfa, 0x0a]), stderr: "", answer: null, count };
  if (behavior.stdout_text !== undefined) return { exit: 0, stdout: behavior.stdout_text, stderr: behavior.stderr || "", answer: null, count };
  const answer = buildAnswer(behavior, count, input);
  return { exit: 0, stdout: "", stderr: behavior.stderr || "", answer: Object.keys(answer).length ? answer : null, count, extra: { prefix: behavior.raw_prefix, unknownField: behavior.unknown_field } };
}

/**
 * Prints an answer in the Claude Code form: `hookSpecificOutput` for tool events and context, the
 * top level `decision` for blocks.
 * @param event - the neutral event name
 * @param answer - the neutral answer
 * @param input - the JSON the hook received
 */
function claudeForm(event, answer, input) {
  const name = claudeEventName(event);
  const out = {};
  const specific = { hookEventName: name };
  if (event === "pre_tool_use") {
    if (answer.decision) { specific.permissionDecision = answer.decision; if (answer.reason) specific.permissionDecisionReason = answer.reason; }
    if (answer.updated_input) specific.updatedInput = agentInput("claudecode", neutralToolName(input.tool_name), answer.updated_input, input.cwd);
  } else if (answer.decision === "block") { out.decision = "block"; out.reason = answer.reason; }
  if (answer.context !== undefined) specific.additionalContext = answer.context;
  if (answer.updated_output !== undefined) specific.updatedToolOutput = claudeToolOutput(input, answer.updated_output);
  if (Object.keys(specific).length > 1) out.hookSpecificOutput = specific;
  if (answer.message) out.systemMessage = answer.message;
  if (answer.end_session) { out.continue = false; out.stopReason = answer.reason || "stopped by a hook"; }
  return out;
}

/**
 * Builds the replacement tool output in the shape Claude Code's Bash tool returns.
 * @param input - the JSON the hook received
 * @param text - the replacement text
 */
function claudeToolOutput(input, text) {
  const original = input.tool_response;
  if (original && typeof original === "object" && "stdout" in original) return { ...original, stdout: text, stderr: "" };
  return text;
}

/**
 * Prints the neutral answer in the form an agent expects. Umbra's form is the flat object; Claude
 * Code's is `hookSpecificOutput` and `decision`.
 * @param form - umbra, claudecode or pi (pi uses the flat form)
 * @param event - the neutral event name
 * @param answer - the neutral answer
 * @param input - the JSON the hook received
 */
export function renderAnswer(form, event, answer, input) {
  return form === "claudecode" ? claudeForm(event, answer, input) : answer;
}

/**
 * Builds the full stdout text of an outcome: the optional text printed before the JSON, the JSON
 * answer in the agent's form, and an unknown field when the behavior asks for one.
 * @param outcome - what `act` returned
 * @param form - umbra, claudecode or pi
 * @param event - the neutral event name
 * @param input - the JSON the hook received
 */
export function stdoutOf(outcome, form, event, input) {
  if (outcome.stdout && outcome.stdout.length) return outcome.stdout;
  if (!outcome.answer && !outcome.extra?.unknownField) return "";
  const body = { ...renderAnswer(form, event, outcome.answer || {}, input) };
  if (outcome.extra?.unknownField) body[outcome.extra.unknownField] = 1;
  const text = JSON.stringify(body);
  return outcome.extra?.prefix ? `${outcome.extra.prefix}\n${text}\n` : `${text}\n`;
}
