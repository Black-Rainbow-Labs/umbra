// Checks the Anthropic mode helpers (task-3017): the Messages API stream reader, the usage
// mapping, the message hashes that ignore cache markers, and the JSON reply reader.

import test from "node:test";
import assert from "node:assert/strict";
import { createAnthropicSseTracker, anthropicUsage, anthropicMessageHashes, describeAnthropicJson, finishReasonOf } from "../src/utils/anthropicShape.mjs";
import { normalizeUsage } from "../src/utils/chatShape.mjs";

/**
 * Builds the SSE text of one Messages API event.
 * @param event - the event object
 */
function sse(event) {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

test("the stream reader keeps usage, the stop reason, tool calls and the first content", () => {
  let first = 0;
  const tracker = createAnthropicSseTracker(() => { first += 1; });
  tracker.push(sse({ type: "message_start", message: { usage: { input_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 1 } } }));
  tracker.push(sse({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }));
  tracker.push(sse({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "plan" } }));
  tracker.push(sse({ type: "content_block_start", index: 1, content_block: { type: "tool_use", name: "Bash", input: {} } }));
  tracker.push(sse({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"command\":\"ls\"}" } }));
  tracker.push(sse({ type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 57 } }));
  const usage = normalizeUsage(tracker.state.usage);
  assert.deepEqual(usage, { prompt_tokens: 1210, cached_tokens: 1000, completion_tokens: 57, reasoning_tokens: 0, cache_write_tokens: 200 });
  assert.equal(tracker.state.finishReason, "tool_calls");
  assert.equal(tracker.state.hasToolCall, true);
  assert.equal(tracker.state.text.reasoning, "plan");
  assert.deepEqual(tracker.state.text.toolCalls, [{ name: "Bash", arguments: "{\"command\":\"ls\"}" }]);
  assert.equal(first, 1);
});

test("max_tokens is counted as a reply cut at the output limit", () => {
  assert.equal(finishReasonOf("max_tokens"), "length");
  assert.equal(finishReasonOf("end_turn"), "stop");
  assert.equal(anthropicUsage(null), null);
});

test("a moved cache marker does not change the message hashes", () => {
  const before = [{ role: "user", content: [{ type: "text", text: "a", cache_control: { type: "ephemeral" } }] }];
  const after = [{ role: "user", content: [{ type: "text", text: "a" }] }];
  assert.deepEqual(anthropicMessageHashes(before), anthropicMessageHashes(after));
});

test("a JSON reply gives usage, tool calls and the stop reason", () => {
  const facts = describeAnthropicJson({ stop_reason: "tool_use", usage: { input_tokens: 5, output_tokens: 9 }, content: [{ type: "text", text: "ok" }, { type: "tool_use", name: "bash", input: { command: "pwd" } }] });
  assert.equal(facts.finishReason, "tool_calls");
  assert.equal(facts.hasToolCall, true);
  assert.equal(facts.usage.prompt_tokens, 5);
  assert.equal(facts.text.content, "ok");
});

test("an empty thinking token count is first content but not first content with text (task-3026)", () => {
  const seen = [];
  const tracker = createAnthropicSseTracker(() => seen.push("first"), () => seen.push("filled"));
  tracker.push(sse({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } }));
  tracker.push(sse({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "", estimated_tokens: 50 } }));
  assert.deepEqual(seen, ["first"]);
  tracker.push(sse({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "SIG" } }));
  tracker.push(sse({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "MORE" } }));
  assert.deepEqual(seen, ["first", "filled"]);
});
