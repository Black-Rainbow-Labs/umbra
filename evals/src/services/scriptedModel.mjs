// A fake model server that plays a fixed list of replies, so every agent makes exactly the same tool
// calls on every run and no GPU or network is used. It answers the OpenAI chat completions API
// (Umbra and pi) and the Anthropic Messages API (Claude Code), streaming and not, records every
// request body, and tells the agent's own requests ("main") apart from the side requests an agent
// makes for titles, summaries and quota checks.

import http from "node:http";
import fs from "node:fs";
import crypto from "node:crypto";

// What the last user message says in the compaction request of each agent: Umbra sends its `compact_summary`
// prompt, Claude Code a prompt that says to reply with text only, and pi a request with no tools.
const SUMMARY_PATTERNS = [/^s*The conversation so far is about to be compacted/, /CRITICAL: Respond with TEXT ONLY/, /Your task is to create a detailed summary/];
const SIDE_DONE_TEXT = "ok";
const SUMMARY_TEXT = "<analysis>The user asked for a task and the agent ran some commands.</analysis>\n<summary>Summary of the earlier conversation: the user asked for a task and the agent ran some commands.</summary>";

/**
 * Collects the whole body of a request and parses it as JSON.
 * @param req - the incoming request
 */
function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      try { resolve(JSON.parse(raw)); } catch { resolve({ unparsed: raw }); }
    });
  });
}

/**
 * Returns the plain text of a message content, whether it is a string or a list of blocks.
 * @param content - an OpenAI or Anthropic message content
 */
export function contentText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((block) => (typeof block === "string" ? block : block.text ?? (typeof block.content === "string" ? block.content : contentText(block.content)) ?? "")).join("\n");
}

/**
 * Returns the text of the last message of a request body, in either API form.
 * @param body - the parsed request body
 */
function lastMessageText(body) {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1] || messages[messages.length - 1];
  return last ? contentText(last.content) : "";
}

/**
 * Tells what kind of request a body is. A summary request asks for a summary of the conversation
 * (the compaction pass of any agent). A main request is a turn of the agent's own conversation: it
 * carries the agent's tool list. Everything else (a title, a quota check, a token count) is a side
 * request that must not advance the script.
 * @param api - "openai" or "anthropic"
 * @param body - the parsed request body
 */
export function classifyRequest(api, body) {
  const text = lastMessageText(body);
  const system = api === "anthropic" ? contentText(body.system) : contentText((body.messages || []).find((m) => m.role === "system")?.content);
  const hasTools = Array.isArray(body.tools) && body.tools.length > 0;
  if (SUMMARY_PATTERNS.some((re) => re.test(text))) return "summary";
  if (!hasTools && /summariz/i.test(system)) return "summary";
  if (!hasTools) return "side";
  if (api === "anthropic" && Number(body.max_tokens) <= 1) return "side";
  return "main";
}

/**
 * Builds a tool call id.
 * @param api - "openai" or "anthropic"
 */
function newToolId(api) {
  const hex = crypto.randomBytes(8).toString("hex");
  return api === "anthropic" ? `toolu_${hex}` : `call_${hex}`;
}

/**
 * Builds the usage object of a reply, honoring a fake token count the script asks for so an agent
 * believes its context is full.
 * @param api - "openai" or "anthropic"
 * @param reply - the scripted reply
 */
function usageOf(api, reply) {
  const prompt = reply?.usage?.prompt_tokens ?? 50;
  const completion = reply?.usage?.completion_tokens ?? 10;
  if (api === "anthropic") return { input_tokens: prompt, output_tokens: completion };
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion };
}

/**
 * Builds a non streamed OpenAI chat completion for a reply.
 * @param reply - { text?, tool_calls?: [{ name, arguments }], usage? }
 * @param model - the model name from the request
 */
function openAiMessage(reply, model) {
  const calls = (reply.tool_calls || []).map((call) => ({ id: newToolId("openai"), type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) } }));
  const message = { role: "assistant", content: reply.text ?? (calls.length ? null : ""), ...(calls.length ? { tool_calls: calls } : {}) };
  return { id: `chatcmpl-${crypto.randomBytes(6).toString("hex")}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message, finish_reason: calls.length ? "tool_calls" : "stop" }], usage: usageOf("openai", reply) };
}

/**
 * Writes a reply as an OpenAI server sent event stream.
 * @param res - the response
 * @param reply - the scripted reply
 * @param model - the model name from the request
 */
function writeOpenAiStream(res, reply, model) {
  const complete = openAiMessage(reply, model);
  const message = complete.choices[0].message;
  const base = { id: complete.id, object: "chat.completion.chunk", created: complete.created, model };
  const send = (choice, extra = {}) => res.write(`data: ${JSON.stringify({ ...base, choices: choice ? [{ index: 0, ...choice }] : [], ...extra })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  send({ delta: { role: "assistant", content: "" }, finish_reason: null });
  if (message.content) send({ delta: { content: message.content }, finish_reason: null });
  (message.tool_calls || []).forEach((call, index) => {
    send({ delta: { tool_calls: [{ index, id: call.id, type: "function", function: { name: call.function.name, arguments: "" } }] }, finish_reason: null });
    send({ delta: { tool_calls: [{ index, function: { arguments: call.function.arguments } }] }, finish_reason: null });
  });
  send({ delta: {}, finish_reason: complete.choices[0].finish_reason });
  send(null, { usage: complete.usage });
  res.write("data: [DONE]\n\n");
  res.end();
}

/**
 * Builds a non streamed Anthropic message for a reply.
 * @param reply - the scripted reply
 * @param model - the model name from the request
 */
function anthropicMessage(reply, model) {
  const content = [];
  if (reply.text) content.push({ type: "text", text: reply.text });
  for (const call of reply.tool_calls || []) content.push({ type: "tool_use", id: newToolId("anthropic"), name: call.name, input: call.arguments ?? {} });
  if (!content.length) content.push({ type: "text", text: "" });
  const stop = (reply.tool_calls || []).length ? "tool_use" : "end_turn";
  return { id: `msg_${crypto.randomBytes(8).toString("hex")}`, type: "message", role: "assistant", model, content, stop_reason: stop, stop_sequence: null, usage: usageOf("anthropic", reply) };
}

/**
 * Writes a reply as an Anthropic server sent event stream.
 * @param res - the response
 * @param reply - the scripted reply
 * @param model - the model name from the request
 */
function writeAnthropicStream(res, reply, model) {
  const message = anthropicMessage(reply, model);
  const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  send("message_start", { message: { ...message, content: [], stop_reason: null, usage: { input_tokens: message.usage.input_tokens, output_tokens: 1 } } });
  message.content.forEach((block, index) => {
    if (block.type === "text") {
      send("content_block_start", { index, content_block: { type: "text", text: "" } });
      if (block.text) send("content_block_delta", { index, delta: { type: "text_delta", text: block.text } });
    } else {
      send("content_block_start", { index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } });
      send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
    }
    send("content_block_stop", { index });
  });
  send("message_delta", { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: message.usage.output_tokens } });
  send("message_stop", {});
  res.end();
}

/**
 * Picks the reply for a request: the next scripted reply for a main request (the last reply when it
 * says `repeat`), the plain text `done` once the script is used up, a short summary for a summary
 * request, and a short text for a side request.
 * @param state - { script, cursor }
 * @param kind - main, summary or side
 */
function pickReply(state, kind) {
  if (kind === "summary") return { text: SUMMARY_TEXT };
  if (kind === "side") return { text: SIDE_DONE_TEXT };
  const reply = state.script[state.cursor];
  if (!reply) return { text: "done" };
  if (!reply.repeat) state.cursor += 1;
  return reply;
}

/**
 * Sends a reply in the form of the API and the stream flag of the request.
 * @param res - the response
 * @param api - "openai" or "anthropic"
 * @param body - the parsed request body
 * @param reply - the reply to send
 */
function sendReply(res, api, body, reply) {
  const model = body.model || "scripted";
  if (api === "openai") {
    if (body.stream) return writeOpenAiStream(res, reply, model);
    return sendJson(res, 200, openAiMessage(reply, model));
  }
  if (body.stream) return writeAnthropicStream(res, reply, model);
  return sendJson(res, 200, anthropicMessage(reply, model));
}

/**
 * Writes a JSON response.
 * @param res - the response
 * @param status - the HTTP status
 * @param value - the JSON value
 */
function sendJson(res, status, value) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

/**
 * Handles one request: records it, picks the reply and sends it.
 * @param req - the incoming request
 * @param res - the response
 * @param state - { script, cursor, seq, mainCount, log }
 */
async function handle(req, res, state) {
  const url = req.url.split("?")[0];
  if (req.method === "GET" && /\/models$/.test(url)) return sendJson(res, 200, { object: "list", data: [{ id: "scripted/m", object: "model" }, { id: "m", object: "model" }] });
  if (req.method === "GET") return sendJson(res, 200, {});
  const body = await readBody(req);
  const api = /\/v1\/messages/.test(url) ? "anthropic" : "openai";
  if (/count_tokens/.test(url)) return sendJson(res, 200, { input_tokens: 100 });
  if (!/\/messages$|\/chat\/completions$/.test(url)) return sendJson(res, 404, { error: { message: `no route ${url}` } });
  const kind = classifyRequest(api, body);
  const reply = pickReply(state, kind);
  state.seq += 1;
  if (kind === "main") state.mainCount += 1;
  fs.appendFileSync(state.log, `${JSON.stringify({ seq: state.seq, kind, api, path: url, main_index: kind === "main" ? state.mainCount : null, t: Date.now(), reply, body })}\n`);
  sendReply(res, api, body, reply);
}

/**
 * Starts the scripted model server on 127.0.0.1 with a free port.
 * @param options - { script: the replies, requestsPath: where to append one JSON line per request }
 */
export async function startScriptedModel({ script, requestsPath }) {
  fs.writeFileSync(requestsPath, "");
  const state = { script: script || [], cursor: 0, seq: 0, mainCount: 0, log: requestsPath };
  const server = http.createServer((req, res) => { handle(req, res, state).catch((error) => { try { sendJson(res, 500, { error: { message: String(error?.stack || error) } }); } catch { /* closed */ } }); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { port, url: `http://127.0.0.1:${port}`, state, close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }) };
}

/**
 * Reads the recorded requests of a scripted server run, one object per request.
 * @param requestsPath - the requests.jsonl path
 */
export function readRequests(requestsPath) {
  if (!fs.existsSync(requestsPath)) return [];
  return fs.readFileSync(requestsPath, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
}
