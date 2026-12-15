// Helpers that read Anthropic Messages API requests and responses for the measuring proxy
// (task-3017). Usage is written in the OpenAI field names the rest of the suite reads, so the
// scorecard needs no second code path.

import { createHash } from "node:crypto";
import { conversationKey } from "./chatShape.mjs";

/**
 * Returns a copy of a value with every `cache_control` field removed. Claude Code moves its cache
 * marker to the newest message on every request, so a hash that kept the marker would see every
 * request as a rewrite of the history.
 * @param value - any JSON value
 */
function withoutCacheControl(value) {
  if (Array.isArray(value)) return value.map(withoutCacheControl);
  if (!value || typeof value !== "object") return value;
  const out = {};
  for (const [key, inner] of Object.entries(value)) if (key !== "cache_control") out[key] = withoutCacheControl(inner);
  return out;
}

/**
 * Returns a short hash of every message in a Messages API request, in order, ignoring cache markers.
 * @param messages - the request's messages
 */
export function anthropicMessageHashes(messages) {
  return messages.map((message) => createHash("sha1").update(JSON.stringify(withoutCacheControl(message))).digest("hex").slice(0, 12));
}

/**
 * Returns the text of a Messages API `system` field, which is a string or a list of text blocks.
 * @param system - the system field
 */
function systemText(system) {
  if (typeof system === "string") return system;
  if (Array.isArray(system)) return system.map((block) => block?.text || "").join("");
  return "";
}

/**
 * Measures the parts of a Messages API request the scorecard reports: message count, hashes, tool
 * count and byte sizes, and what the agent asked for (max_tokens, thinking, effort).
 * @param body - the parsed request JSON
 */
export function describeAnthropicRequest(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  return {
    messageCount: messages.length,
    messageHashes: anthropicMessageHashes(messages),
    conversation: conversationKey(systemText(body.system), withoutCacheControl(messages.find((m) => m.role === "user"))),
    toolCount: tools.length,
    systemBytes: Buffer.byteLength(systemText(body.system), "utf8"),
    toolsBytes: tools.length ? Buffer.byteLength(JSON.stringify(tools), "utf8") : 0,
    stream: body.stream === true,
    requestModel: body.model || null,
    agentSampling: { temperature: body.temperature ?? null, top_p: body.top_p ?? null, top_k: body.top_k ?? null, max_tokens: body.max_tokens ?? null, thinking: body.thinking ?? null, effort: body.output_config?.effort ?? null },
  };
}

/**
 * Turns a Messages API usage object into the OpenAI shaped usage the suite records. Prompt tokens
 * are every input token, cached or not; cached tokens are the cache reads; cache writes are kept
 * apart because they cost more than plain input.
 * @param usage - { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens }
 */
export function anthropicUsage(usage) {
  if (!usage) return null;
  const read = usage.cache_read_input_tokens || 0;
  const write = usage.cache_creation_input_tokens || 0;
  return {
    prompt_tokens: (usage.input_tokens || 0) + read + write,
    prompt_tokens_details: { cached_tokens: read },
    completion_tokens: usage.output_tokens || 0,
    completion_tokens_details: { reasoning_tokens: 0 },
    cache_write_tokens: write,
  };
}

/**
 * Maps a Messages API stop reason to the finish reasons the suite counts.
 * @param stopReason - end_turn, tool_use, max_tokens, stop_sequence, pause_turn, refusal or null
 */
export function finishReasonOf(stopReason) {
  if (!stopReason) return null;
  if (stopReason === "max_tokens") return "length";
  if (stopReason === "tool_use") return "tool_calls";
  return "stop";
}

/**
 * Creates a reader for a Messages API event stream that keeps the facts the proxy records.
 * @param onFirstContent - called once when the first text, thinking or tool call delta arrives
 * @param onFirstNonEmpty - called once on the first delta whose text, thinking, signature or tool
 *   input is not empty. With the thinking token count beta the first delta is an empty count.
 */
export function createAnthropicSseTracker(onFirstContent, onFirstNonEmpty = () => {}) {
  const state = { buffer: "", raw: {}, usage: null, timings: null, finishReason: null, stopReason: null, hasToolCall: false, sawContent: false, chunks: 0, text: { content: "", reasoning: "", toolCalls: [] } };
  const push = (text) => {
    state.buffer += text;
    let index = state.buffer.indexOf("\n");
    while (index >= 0) {
      const line = state.buffer.slice(0, index).trim();
      state.buffer = state.buffer.slice(index + 1);
      if (line.startsWith("data:")) readEvent(state, line.slice(5).trim(), onFirstContent, onFirstNonEmpty);
      index = state.buffer.indexOf("\n");
    }
  };
  return { push, state };
}

/**
 * Reads one stream event and updates the tracker state.
 * @param state - the tracker state
 * @param data - the text after "data:"
 * @param onFirstContent - called once on the first content delta
 * @param onFirstNonEmpty - called once on the first delta with content that is not empty
 */
function readEvent(state, data, onFirstContent, onFirstNonEmpty) {
  let event;
  try { event = JSON.parse(data); } catch { return; }
  state.chunks += 1;
  if (event.type === "message_start") Object.assign(state.raw, event.message?.usage || {});
  if (event.type === "message_delta") {
    Object.assign(state.raw, Object.fromEntries(Object.entries(event.usage || {}).filter(([, v]) => v !== null && v !== undefined)));
    if (event.delta?.stop_reason) { state.stopReason = event.delta.stop_reason; state.finishReason = finishReasonOf(event.delta.stop_reason); }
  }
  if (event.type === "content_block_start" && event.content_block?.type === "tool_use") {
    state.hasToolCall = true;
    state.text.toolCalls.push({ name: event.content_block.name || "", arguments: "" });
  }
  if (event.type === "content_block_delta") readDelta(state, event.delta || {}, onFirstContent, onFirstNonEmpty);
  state.usage = anthropicUsage(state.raw);
}

/**
 * Appends one content delta to the kept reply text and reports the first content.
 * @param state - the tracker state
 * @param delta - the delta of a content_block_delta event
 * @param onFirstContent - called once on the first content delta
 * @param onFirstNonEmpty - called once on the first delta with content that is not empty
 */
function readDelta(state, delta, onFirstContent, onFirstNonEmpty) {
  if (delta.type === "text_delta") state.text.content += delta.text || "";
  if (delta.type === "thinking_delta") state.text.reasoning += delta.thinking || "";
  if (delta.type === "input_json_delta" && state.text.toolCalls.length) state.text.toolCalls[state.text.toolCalls.length - 1].arguments += delta.partial_json || "";
  if (!state.sawContent) { state.sawContent = true; onFirstContent(); }
  const filled = ["text", "thinking", "signature", "partial_json"].some((key) => typeof delta[key] === "string" && delta[key] !== "");
  if (filled && !state.sawNonEmpty) { state.sawNonEmpty = true; onFirstNonEmpty(); }
}

/**
 * Reads the recorded facts from a complete, non streaming Messages API response.
 * @param json - the parsed response JSON
 */
export function describeAnthropicJson(json) {
  const content = Array.isArray(json?.content) ? json.content : [];
  const toolUses = content.filter((block) => block.type === "tool_use");
  return {
    usage: anthropicUsage(json?.usage),
    timings: null,
    finishReason: finishReasonOf(json?.stop_reason),
    stopReason: json?.stop_reason || null,
    hasToolCall: toolUses.length > 0,
    text: { content: content.filter((b) => b.type === "text").map((b) => b.text).join(""), reasoning: content.filter((b) => b.type === "thinking").map((b) => b.thinking).join(""), toolCalls: toolUses.map((b) => ({ name: b.name, arguments: JSON.stringify(b.input) })) },
  };
}
