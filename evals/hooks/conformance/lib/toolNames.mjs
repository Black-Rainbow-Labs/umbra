// Turns the neutral tool calls of a scenario into each agent's own tool name and argument names,
// and maps an agent's tool names back to the neutral ones.

import path from "node:path";

/**
 * Quotes a string for a POSIX shell command.
 * @param text - the text
 */
function shellQuote(text) {
  return `'${String(text).replace(/'/g, `'\\''`)}'`;
}

/**
 * Translates one neutral tool call for Umbra: `bash {command}`, `edit {path, old_text, new_text}`.
 * Umbra has no read or write tool, so those go through bash.
 * @param call - the neutral call
 */
function forUmbra(call) {
  if (call.tool === "bash") return { name: "bash", arguments: { command: call.command } };
  if (call.tool === "edit") return { name: "edit", arguments: { path: call.path, old_text: call.old_text, new_text: call.new_text } };
  if (call.tool === "read") return { name: "bash", arguments: { command: `cat ${shellQuote(call.path)}` } };
  if (call.tool === "write") return { name: "bash", arguments: { command: `printf '%s' ${shellQuote(call.content)} > ${shellQuote(call.path)}` } };
  return { name: `mcp__${call.server}__${call.name}`, arguments: call.arguments || {} };
}

/**
 * Translates one neutral tool call for Claude Code, which wants absolute file paths.
 * @param call - the neutral call
 * @param workspace - the absolute workspace folder
 */
function forClaudeCode(call, workspace) {
  const abs = (p) => path.resolve(workspace, p);
  if (call.tool === "bash") return { name: "Bash", arguments: { command: call.command } };
  if (call.tool === "edit") return { name: "Edit", arguments: { file_path: abs(call.path), old_string: call.old_text, new_string: call.new_text } };
  if (call.tool === "read") return { name: "Read", arguments: { file_path: abs(call.path) } };
  if (call.tool === "write") return { name: "Write", arguments: { file_path: abs(call.path), content: call.content } };
  return { name: `mcp__${call.server}__${call.name}`, arguments: call.arguments || {} };
}

/**
 * Translates one neutral tool call for pi: `bash {command}`, `edit {path, edits}`, `write`, `read`.
 * @param call - the neutral call
 */
function forPi(call) {
  if (call.tool === "bash") return { name: "bash", arguments: { command: call.command } };
  if (call.tool === "edit") return { name: "edit", arguments: { path: call.path, edits: [{ oldText: call.old_text, newText: call.new_text }] } };
  if (call.tool === "read") return { name: "read", arguments: { path: call.path } };
  if (call.tool === "write") return { name: "write", arguments: { path: call.path, content: call.content } };
  return { name: `mcp__${call.server}__${call.name}`, arguments: call.arguments || {} };
}

/**
 * Translates a neutral tool call for an agent.
 * @param agent - umbra, claudecode or pi
 * @param call - the neutral call: { tool: bash|edit|write|read|mcp, ... }
 * @param workspace - the absolute workspace folder
 */
export function translateCall(agent, call, workspace) {
  if (agent === "umbra") return forUmbra(call);
  if (agent === "claudecode") return forClaudeCode(call, workspace);
  return forPi(call);
}

/**
 * Translates the scripted replies of a scenario into the replies the scripted model plays. A reply
 * marked `compact` reports a full context window, so the agent compacts before its next request.
 * @param agent - umbra, claudecode or pi
 * @param script - the neutral replies
 * @param workspace - the absolute workspace folder
 * @param fullTokens - the prompt token count that makes the agent believe its context is full
 * @param compactLimit - how many of the marked replies report a full context for this agent
 * @param compactSkip - how many marked replies come first and report a normal context, for an agent
 * that would otherwise compact twice for one summary
 */
export function translateScript(agent, script, workspace, fullTokens, compactLimit = 99, compactSkip = 0) {
  let compactSeen = 0;
  return script.map((reply) => {
    const out = {};
    if (reply.text !== undefined) out.text = reply.text;
    if (reply.repeat) out.repeat = true;
    if (reply.tool_calls) out.tool_calls = reply.tool_calls.map((call) => translateCall(agent, call, workspace));
    if (reply.compact && (compactSeen += 1) > compactSkip && compactSeen <= compactSkip + compactLimit) out.usage = { prompt_tokens: fullTokens, completion_tokens: 10 };
    return out;
  });
}

/**
 * Returns the neutral name of an agent's tool name: bash, edit, write, read, or the mcp name.
 * @param toolName - the agent's tool name
 */
export function neutralToolName(toolName) {
  return String(toolName || "").toLowerCase().startsWith("mcp__") ? String(toolName) : String(toolName || "").toLowerCase();
}

/**
 * Returns the agent's own tool name for a neutral one, for building matchers.
 * @param agent - umbra, claudecode or pi
 * @param neutral - bash, edit, write, read, or an `mcp__server__tool` name
 */
export function agentToolName(agent, neutral) {
  if (agent !== "claudecode" || neutral.startsWith("mcp__")) return neutral;
  return { bash: "Bash", edit: "Edit", write: "Write", read: "Read" }[neutral] || neutral;
}

/**
 * Turns a neutral replacement input into the argument names of an agent's tool.
 * @param agent - umbra, claudecode or pi
 * @param tool - the neutral tool name
 * @param input - neutral args: { command } or { path, old_text, new_text }
 * @param workspace - the absolute workspace folder
 */
export function agentInput(agent, tool, input, workspace) {
  if (tool === "bash") return { command: input.command };
  if (tool === "edit" && agent === "claudecode") return { file_path: path.resolve(workspace, input.path), old_string: input.old_text, new_string: input.new_text };
  if (tool === "edit" && agent === "pi") return { path: input.path, edits: [{ oldText: input.old_text, newText: input.new_text }] };
  return input;
}
