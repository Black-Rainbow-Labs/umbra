//! The Anthropic Messages API (`POST /v1/messages`), called over plain HTTP because Rust has no
//! official Anthropic SDK.

use std::time::{Duration, Instant};

use anyhow::Result;
use serde_json::{json, Map, Value};

use super::anthropic_stream::{MessageStreamAssembler, StreamFailure};

use super::credentials::{anthropic_credential, Credential};
use super::pricing::{cost_of, price_for};
use super::{apply_extra_body, retry_count, with_retries, DeltaSink, Provider, ProviderError, ToolSpec};
use crate::models::config::ProviderConfig;
use crate::models::message::{Message, Role, ToolCall};
use crate::models::model_response::{ModelResponse, ReplyDelta, Usage};
use crate::models::image::ImageData;
use crate::models::model_catalog::known_max_output;
use crate::utils::http::{http_agent, post_json_interruptible, post_stream, StreamEvent};
use crate::utils::tokens::known_context_window;

/// The system text a Claude Code login must send first. Requests made with that login are
/// refused (HTTP 429) without it.
const CLAUDE_CODE_IDENTITY: &str = "You are Claude Code, Anthropic's official CLI for Claude.";

/// The key in `Message.extra` that holds the assistant's raw content blocks. They are sent back
/// exactly as received, because current Claude models reject edited thinking blocks.
pub const RAW_CONTENT_KEY: &str = "anthropic_content";

/// The beta that makes a streamed reply send the estimated count of its thinking tokens while
/// the model thinks, about once a second. Without it nothing arrives until the thinking ends,
/// which can take 10 seconds or more. Umbra shows the count in the status bar.
const THINKING_TOKEN_COUNT_BETA: &str = "thinking-token-count-2026-05-13";

/// A Claude model.
pub struct AnthropicProvider {
    config: ProviderConfig,
    model: String,
    credential: Credential,
    agent: ureq::Agent,
    /// Set when the server refused the thinking token count beta, so later requests leave it out.
    token_count_refused: std::cell::Cell<bool>,
    /// The end of the masked part of the history in the last request, as a converted message index.
    masked_end: std::cell::Cell<Option<usize>>,
}

impl AnthropicProvider {
    /// Builds the provider and resolves its credential.
    /// @param config - the provider settings
    /// @param model - the model id, such as claude-haiku-5-5
    pub fn new(config: ProviderConfig, model: &str) -> Result<Self> {
        let credential = anthropic_credential(&config)?;
        Ok(AnthropicProvider { config, model: model.to_string(), credential, agent: http_agent(600), token_count_refused: std::cell::Cell::new(false), masked_end: std::cell::Cell::new(None) })
    }

    /// Builds the request body.
    /// @param messages - the conversation
    /// @param tools - the tools offered to the model
    fn request_body(&self, messages: &[Message], tools: &[ToolSpec]) -> Value {
        let marked = self.breakpoint_messages(messages);
        // Four breakpoints at most: the newest message, the marked messages, and the system text
        // when there is room. Once the kept first part is marked, its entry holds the system text.
        let system_mark = marked.len() + 1 < 4;
        let mut body = json!({
            "model": self.model,
            "max_tokens": self.max_tokens(),
            "system": self.system_blocks(messages, system_mark),
            "messages": with_message_breakpoints(convert_messages(messages), &marked),
        });
        if self.streaming() {
            body["stream"] = json!(true);
        }
        if !tools.is_empty() {
            body["tools"] = Value::Array(tools.iter().map(tool_definition).collect());
        }
        if let Some(temperature) = self.config.temperature {
            body["temperature"] = json!(temperature);
        }
        if let Some(effort) = &self.config.effort {
            body["output_config"] = json!({ "effort": effort });
        }
        apply_extra_body(&mut body, &self.config);
        body
    }

    /// The converted messages that get a cache breakpoint besides the newest one. Before anything
    /// is masked it is the task message. After that it is the end of the masked part, and on the
    /// request where a mask pass moved that end, the previous end too: the API looks for an
    /// earlier cache entry only 20 blocks back from a breakpoint, and the new end can be further
    /// than that from the old one, whose entry holds everything the pass did not change.
    /// @param messages - the conversation
    fn breakpoint_messages(&self, messages: &[Message]) -> Vec<usize> {
        let end = masked_prefix_end(messages);
        let previous = self.masked_end.replace(end);
        let kept = kept_first_message(messages);
        let mut marked: Vec<usize> = match (kept, end) {
            (Some(kept), _) => vec![kept],
            (None, None) => convert_messages_first_user(messages).into_iter().collect(),
            (None, Some(_)) => Vec::new(),
        };
        if let Some(end) = end {
            if let Some(previous) = previous.filter(|&p| p < end) {
                marked.push(previous);
            }
            marked.push(end);
        }
        marked.sort_unstable();
        marked.dedup();
        marked
    }

    /// Returns true when replies are streamed, which is the default.
    fn streaming(&self) -> bool {
        self.config.stream.unwrap_or(true)
    }

    /// The `max_tokens` of a request: the configured value, else the model's largest output from
    /// the catalog when streaming, else 16,000. A request that does not stream keeps 16,000,
    /// because a long reply without streaming can outlast the HTTP time limit.
    fn max_tokens(&self) -> u64 {
        if let Some(configured) = self.config.max_tokens {
            return configured as u64;
        }
        let largest = known_max_output(self.model.trim_end_matches("[1m]"));
        largest.filter(|_| self.streaming()).unwrap_or(16000)
    }

    /// Collects the system messages into system blocks, with the Claude Code identity first when
    /// the Claude Code login is in use. The part of the system prompt that is the same in every
    /// session ends with a cache breakpoint, and the part that differs between sessions (the
    /// working directory and what follows it) goes in a block after it, so a new session in
    /// another folder reads the tools and the fixed instructions from the prompt cache.
    /// @param messages - the conversation
    /// @param mark - false when the other breakpoints leave no room for one on the system text
    fn system_blocks(&self, messages: &[Message], mark: bool) -> Value {
        let mut blocks = Vec::new();
        if matches!(self.credential, Credential::OAuthToken(_)) {
            blocks.push(json!({ "type": "text", "text": CLAUDE_CODE_IDENTITY }));
        }
        let mut breakpoint = None;
        for message in messages.iter().filter(|m| m.role == Role::System) {
            let (fixed, session) = split_session_lines(&message.content);
            blocks.push(json!({ "type": "text", "text": fixed }));
            if breakpoint.is_none() && !session.is_empty() {
                breakpoint = Some(blocks.len() - 1);
            }
            if !session.is_empty() {
                blocks.push(json!({ "type": "text", "text": session }));
            }
        }
        if let Some(index) = breakpoint.or(blocks.len().checked_sub(1)).filter(|_| mark) {
            blocks[index]["cache_control"] = json!({ "type": "ephemeral" });
        }
        Value::Array(blocks)
    }

    /// Builds the request headers for the credential in use.
    fn headers(&self) -> Vec<(String, String)> {
        let mut headers = vec![("anthropic-version".to_string(), "2023-06-01".to_string())];
        match &self.credential {
            Credential::ApiKey(key) => headers.push(("x-api-key".into(), key.clone())),
            Credential::OAuthToken(token) => headers.push(("authorization".into(), format!("Bearer {token}"))),
        }
        let betas = self.betas();
        if !betas.is_empty() {
            headers.push(("anthropic-beta".into(), betas.join(",")));
        }
        headers.extend(self.config.headers.iter().map(|(k, v)| (k.clone(), v.clone())));
        headers
    }

    /// The betas a request asks for: the OAuth beta with a Claude Code login, and the thinking
    /// token count beta on a streamed request to a Claude model, unless the server refused it.
    fn betas(&self) -> Vec<&'static str> {
        let mut betas = Vec::new();
        if matches!(self.credential, Credential::OAuthToken(_)) {
            betas.push("oauth-2025-04-20");
        }
        if self.streaming() && self.model.starts_with("claude") && !self.token_count_refused.get() {
            betas.push(THINKING_TOKEN_COUNT_BETA);
        }
        betas
    }

    /// Sends one request. When a server refuses the thinking token count beta (HTTP 400 that
    /// names it), sends it again without the beta and leaves the beta out for the session. When
    /// the request failed before any reply arrived, as when a kept alive connection was closed by
    /// the other end while idle, sends it again at once on a new connection instead of waiting
    /// for the retry delay.
    /// @param body - the request body
    /// @param sink - receives the pieces of a streamed reply
    fn send_once(&self, body: &Value, sink: &mut DeltaSink) -> Result<ModelResponse, ProviderError> {
        match self.send(body, sink) {
            Err(error) if refuses_token_count(&error) && !self.token_count_refused.get() => {
                self.token_count_refused.set(true);
                self.send(body, sink)
            }
            Err(error) if error.message.starts_with(NO_REPLY_PREFIX) => self.send(body, sink),
            other => other,
        }
    }

    /// Sends one request and parses the reply. Both ways of sending give up as soon as Ctrl+C
    /// is pressed.
    /// @param body - the request body
    /// @param sink - receives the pieces of a streamed reply
    fn send(&self, body: &Value, sink: &mut DeltaSink) -> Result<ModelResponse, ProviderError> {
        sink.start_attempt();
        let url = format!("{}/v1/messages", self.config.base_url.trim_end_matches('/'));
        let started = Instant::now();
        let sent = if self.streaming() { self.send_streaming(&url, body, started, sink) } else { self.send_whole(&url, body).map(|raw| (raw, StreamTimes::default())) };
        let (raw, times) = sent.map_err(|error| error.naming_host(&url))?;
        let mut response = parse_response(&raw);
        response.cost = cost_of(&response.usage, price_for(&self.model, &self.config));
        response.timing = call_timing(started.elapsed(), times);
        Ok(response)
    }

    /// Sends a request without streaming and returns the reply JSON. The request runs on a
    /// worker thread so Ctrl+C stops the wait at once; the server still finishes the reply.
    /// @param url - the endpoint
    /// @param body - the request body
    fn send_whole(&self, url: &str, body: &Value) -> Result<Value, ProviderError> {
        let reply = post_json_interruptible(&self.agent, url, &self.headers(), body).map_err(ProviderError::from_request)?;
        if matches!(self.credential, Credential::OAuthToken(_)) {
            crate::services::usage_service::from_headers(&reply.headers);
        }
        if reply.status != 200 {
            return Err(ProviderError::from_status(reply.status, &reply.body));
        }
        serde_json::from_str(&reply.body).map_err(|e| ProviderError::fatal(format!("bad JSON from Anthropic: {e}")))
    }

    /// Sends a streaming request and joins its events into the JSON a whole reply would have
    /// had. Also returns how long after `started` the first event and the first content came.
    /// While the model thinks, the status bar shows the API's estimate of its thinking tokens.
    /// On Ctrl+C the stream is dropped, which closes the connection at the next event.
    /// @param url - the endpoint
    /// @param body - the request body
    /// @param started - when the call began
    /// @param sink - receives each piece of text and thinking as it arrives
    fn send_streaming(&self, url: &str, body: &Value, started: Instant, sink: &mut DeltaSink) -> Result<(Value, StreamTimes), ProviderError> {
        let stream = post_stream(&self.agent, url, &self.headers(), body);
        let mut assembler = MessageStreamAssembler::new(started);
        let result = read_stream(&stream, &mut assembler, sink);
        crate::utils::console::show_thinking_tokens(None);
        result?;
        let times = StreamTimes { first_event: assembler.first_event, first_token: assembler.first_token };
        let raw = assembler.finish().map_err(stream_error)?;
        Ok((raw, times))
    }
}

/// When the first stream event and the first content of a streamed reply arrived.
#[derive(Default)]
struct StreamTimes {
    first_event: Option<Duration>,
    first_token: Option<Duration>,
}

/// How the error of a request that got no reply at all begins.
const NO_REPLY_PREFIX: &str = "the request to Anthropic got no reply";

/// Returns true for an HTTP 400 that names the thinking token count beta.
/// @param error - the failed request
fn refuses_token_count(error: &ProviderError) -> bool {
    error.message.starts_with("HTTP 400") && error.message.contains(THINKING_TOKEN_COUNT_BETA)
}

/// Reads a stream's events into the assembler until it ends, showing the thinking estimate as
/// it changes. The usage headers of a Claude Code login are read when the reply starts.
/// @param stream - the streamed reply
/// @param assembler - collects the events
/// @param sink - receives each piece of text and thinking
fn read_stream(stream: &crate::utils::http::EventStream, assembler: &mut MessageStreamAssembler, sink: &mut DeltaSink) -> Result<(), ProviderError> {
    let mut status = 0;
    loop {
        match stream.next().map_err(ProviderError::from_request)? {
            StreamEvent::Failed(message) if status == 0 => return Err(ProviderError::network(format!("{NO_REPLY_PREFIX}: {message}"))),
            StreamEvent::Start(code, headers) => {
                status = code;
                crate::services::usage_service::from_headers(&headers);
            }
            StreamEvent::ErrorBody(text) => return Err(ProviderError::from_status(status, &text)),
            StreamEvent::Line(line) => {
                assembler.push_line(&line);
                sink.send(assembler.take_deltas());
                crate::utils::console::show_thinking_tokens(assembler.estimated_thinking.filter(|_| assembler.first_token.is_none()));
            }
            StreamEvent::End => return Ok(()),
            StreamEvent::Failed(message) => return Err(ProviderError::network(format!("the stream from Anthropic broke: {message}"))),
        }
    }
}

/// Turns a stream that gave no usable reply into a provider error. An `error` event is
/// retryable unless it says the request itself is wrong, and a stream cut off before
/// `message_stop` is retryable.
/// @param failure - why the stream failed
fn stream_error(failure: StreamFailure) -> ProviderError {
    match failure {
        StreamFailure::Broken(message) => ProviderError::network(format!("the stream from Anthropic broke: {message}")),
        StreamFailure::Error(error) => {
            let kind = error["type"].as_str().unwrap_or("");
            let status = match kind {
                "invalid_request_error" => 400,
                "authentication_error" => 401,
                "permission_error" => 403,
                "not_found_error" => 404,
                "request_too_large" => 413,
                "rate_limit_error" => 429,
                _ => 529,
            };
            ProviderError::from_status(status, &json!({ "type": "error", "error": error }).to_string())
        }
    }
}

/// Builds the timing record of one call, kept in the trajectory so a run's speed can be read
/// without a proxy.
/// @param total - how long the whole call took
/// @param times - when the first event and the first content arrived, if streamed
fn call_timing(total: Duration, times: StreamTimes) -> Value {
    let mut timing = json!({ "total_ms": total.as_millis() as u64 });
    if let Some(first) = times.first_token {
        timing["first_token_ms"] = json!(first.as_millis() as u64);
    }
    if let Some(first) = times.first_event {
        timing["first_event_ms"] = json!(first.as_millis() as u64);
    }
    timing
}

impl Provider for AnthropicProvider {
    /// Sends the conversation, retrying rate limits and server errors.
    /// @param messages - the conversation
    /// @param tools - the tools offered to the model
    /// @param on_delta - receives each piece of a streamed reply
    fn complete_streaming(&mut self, messages: &[Message], tools: &[ToolSpec], on_delta: &mut dyn FnMut(ReplyDelta)) -> Result<ModelResponse, ProviderError> {
        let body = self.request_body(messages, tools);
        let mut sink = DeltaSink::new(on_delta);
        with_retries(retry_count(&self.config), || self.send_once(&body, &mut sink))
    }

    /// The model id.
    fn model_name(&self) -> &str {
        &self.model
    }

    /// The settings recorded in the trajectory.
    fn describe(&self) -> Value {
        json!({ "provider": "anthropic", "model_name": self.model, "base_url": self.config.base_url, "auth": self.credential.kind(), "max_tokens": self.max_tokens(), "stream": self.streaming() })
    }

    /// The window from the built in table: one million tokens for a `[1m]` model id, 200,000
    /// for other Claude models.
    fn context_window(&mut self) -> Option<u64> {
        known_context_window(&self.model)
    }
}

/// Builds one tool definition. Tools are not sent with `strict: true`: on Claude Haiku 5.5 strict
/// mode added about 400 ms before the first streamed event of every request (task-3026, a median
/// of 1,162 to 1,358 ms against 776 to 812 ms on the same request), and the malformed call it
/// prevents was one call in 4,482 requests, which Umbra answers with a format error.
/// @param tool - the tool
fn tool_definition(tool: &ToolSpec) -> Value {
    json!({ "name": tool.name, "description": tool.description, "input_schema": tool.input_schema })
}

/// The line that starts the part of the system prompt that differs between sessions.
const SESSION_LINES_START: &str = "
<system_information>";

/// Splits a system prompt before its `<system_information>` part. Returns the whole text and an
/// empty second part when there is none.
/// @param text - the system prompt
fn split_session_lines(text: &str) -> (&str, &str) {
    match text.find(SESSION_LINES_START) {
        Some(at) if at > 0 => (&text[..at], &text[at + 1..]),
        _ => (text, ""),
    }
}

/// Adds cache breakpoints to the converted messages: on the last block of the first user
/// message, so the prefix up to the task survives a compaction that rewrites later messages; on
/// the end of the part already masked by compaction, so the next mask pass, which changes only
/// later outputs, reads that part from the cache; and on the last block of the newest message
/// when it is a user message, so the next request reads everything before its new part.
/// Assistant blocks are never marked, because thinking blocks are sent back exactly as received.
/// @param messages - the converted messages
/// @param marked - the converted messages to mark besides the newest one
fn with_message_breakpoints(mut messages: Value, marked: &[usize]) -> Value {
    let Some(list) = messages.as_array_mut() else { return messages };
    let last = list.len().checked_sub(1);
    for index in marked.iter().copied().chain(last) {
        let Some(message) = list.get_mut(index) else { continue };
        if message["role"] != "user" {
            continue;
        }
        if let Some(block) = message["content"].as_array_mut().and_then(|blocks| blocks.last_mut()) {
            block["cache_control"] = json!({ "type": "ephemeral" });
        }
    }
    messages
}

/// The converted index of the user message that holds the end of the kept first part of the
/// history, which a mask pass never changes.
/// @param messages - the conversation
fn kept_first_message(messages: &[Message]) -> Option<usize> {
    let marked = messages.iter().position(|m| m.extra.get(crate::services::compaction_service::KEPT_FIRST_END_KEY).and_then(Value::as_bool).unwrap_or(false))?;
    let mut index: Option<usize> = None;
    let mut last_role = "";
    for message in &messages[..=marked] {
        let Some((role, _)) = convert_message(message) else { continue };
        if role != last_role {
            index = Some(index.map_or(0, |i| i + 1));
            last_role = role;
        }
    }
    index.filter(|_| last_role == "user")
}

/// The converted index of the first user message, the task.
/// @param messages - the conversation
fn convert_messages_first_user(messages: &[Message]) -> Option<usize> {
    convert_messages(messages).as_array()?.iter().position(|m| m["role"] == "user")
}

/// Finds the converted message that ends the part of the history compaction has masked: the user
/// message that holds the newest masked output, or the user message before it when that message
/// also holds an output that is not masked. A later mask pass changes only outputs newer than the
/// newest masked one, because short outputs are never masked and every longer output older than
/// the protected newest ones already is. Messages are counted the way `convert_messages` joins
/// them, so the index is a converted one.
/// @param messages - the conversation
fn masked_prefix_end(messages: &[Message]) -> Option<usize> {
    let mut index: Option<usize> = None;
    let mut last_role = "";
    let mut users: Vec<(usize, bool)> = Vec::new();
    let mut newest_masked: Option<usize> = None;
    for message in messages {
        let Some((role, _)) = convert_message(message) else { continue };
        if role != last_role {
            index = Some(index.map_or(0, |i| i + 1));
            last_role = role;
            if role == "user" {
                users.push((index.unwrap_or(0), false));
            }
        }
        let output = message.role == Role::Tool || message.extra.get("raw_output").is_some_and(|v| !v.is_null());
        if !output {
            continue;
        }
        let masked = message.extra.get("masked").and_then(Value::as_bool).unwrap_or(false);
        if masked {
            newest_masked = index;
        } else if let Some(last) = users.last_mut() {
            last.1 = true;
        }
    }
    let newest = newest_masked?;
    let at = users.iter().position(|(i, _)| *i == newest)?;
    let chosen = if users[at].1 { at.checked_sub(1)? } else { at };
    Some(users[chosen].0).filter(|&i| i > 0)
}

/// Converts the history into Anthropic messages. Tool results become `tool_result` blocks in a
/// user message, and messages with the same role in a row are joined into one.
/// @param messages - the conversation
pub fn convert_messages(messages: &[Message]) -> Value {
    let mut out: Vec<Value> = Vec::new();
    for message in messages {
        let Some((role, blocks)) = convert_message(message) else { continue };
        match out.last_mut() {
            Some(last) if last["role"] == role => last["content"].as_array_mut().expect("content is an array").extend(blocks),
            _ => out.push(json!({ "role": role, "content": blocks })),
        }
    }
    Value::Array(out)
}

/// Converts one message into a role and its content blocks. System and exit messages return None.
/// @param message - one history entry
fn convert_message(message: &Message) -> Option<(&'static str, Vec<Value>)> {
    match message.role {
        Role::System | Role::Exit => None,
        Role::User => Some(("user", user_blocks(message))),
        Role::Tool => Some(("user", vec![tool_result_block(message)])),
        Role::Assistant => Some(("assistant", assistant_blocks(message))),
    }
}

/// Returns a user message's blocks: its images first, as Anthropic recommends, then its text.
/// @param message - a user message
fn user_blocks(message: &Message) -> Vec<Value> {
    let mut blocks: Vec<Value> = message.images.iter().map(image_block).collect();
    blocks.push(text_block(&message.content));
    blocks
}

/// Builds a tool result. With images its content is a list of the text and image blocks.
/// @param message - a tool message
fn tool_result_block(message: &Message) -> Value {
    let id = message.tool_call_id.clone().unwrap_or_default();
    if message.images.is_empty() {
        return json!({ "type": "tool_result", "tool_use_id": id, "content": message.content });
    }
    let mut content = vec![text_block(&message.content)];
    content.extend(message.images.iter().map(image_block));
    json!({ "type": "tool_result", "tool_use_id": id, "content": content })
}

/// Builds a base64 image block.
/// @param image - the image
fn image_block(image: &ImageData) -> Value {
    json!({ "type": "image", "source": { "type": "base64", "media_type": image.media_type, "data": image.data } })
}

/// Returns the assistant's content blocks: the raw blocks from the API when present, otherwise
/// text and tool use blocks built from the message.
/// @param message - an assistant message
fn assistant_blocks(message: &Message) -> Vec<Value> {
    if let Some(Value::Array(raw)) = message.extra.get(RAW_CONTENT_KEY) {
        if !raw.is_empty() {
            return raw.clone();
        }
    }
    let mut blocks = Vec::new();
    if !message.content.trim().is_empty() {
        blocks.push(text_block(&message.content));
    }
    for call in &message.tool_calls {
        blocks.push(json!({ "type": "tool_use", "id": call.id, "name": call.name, "input": call.arguments }));
    }
    if blocks.is_empty() {
        blocks.push(text_block("(no output)"));
    }
    blocks
}

/// Builds a text block, replacing empty text, which the API rejects.
/// @param text - the block text
fn text_block(text: &str) -> Value {
    let text = if text.is_empty() { "(empty)" } else { text };
    json!({ "type": "text", "text": text })
}

/// Reads text, tool calls, the stop reason and token counts out of a Messages API reply.
/// @param raw - the response JSON
pub fn parse_response(raw: &Value) -> ModelResponse {
    let blocks = raw["content"].as_array().cloned().unwrap_or_default();
    let mut text = Vec::new();
    let mut tool_calls = Vec::new();
    for block in &blocks {
        match block["type"].as_str() {
            Some("text") => text.push(block["text"].as_str().unwrap_or("").to_string()),
            Some("tool_use") => tool_calls.push(ToolCall { id: block["id"].as_str().unwrap_or("").into(), name: block["name"].as_str().unwrap_or("").into(), arguments: block["input"].clone() }),
            _ => {}
        }
    }
    let usage = &raw["usage"];
    let usage = Usage {
        input_tokens: usage["input_tokens"].as_u64().unwrap_or(0),
        output_tokens: usage["output_tokens"].as_u64().unwrap_or(0),
        cache_read_tokens: usage["cache_read_input_tokens"].as_u64().unwrap_or(0),
        cache_write_tokens: usage["cache_creation_input_tokens"].as_u64().unwrap_or(0),
        reasoning_tokens: 0,
    };
    let finish_reason = match raw["stop_reason"].as_str().unwrap_or("") {
        "max_tokens" => "length".to_string(),
        "tool_use" => "tool_calls".to_string(),
        other => other.to_string(),
    };
    let mut response = ModelResponse { content: text.join("\n"), tool_calls, finish_reason, usage, cost: 0.0, raw: raw.clone(), timing: Value::Null };
    response.raw = attach_raw_content(raw, Value::Array(blocks));
    response
}

/// Keeps the whole reply for the trajectory and marks the content blocks for replay.
/// @param raw - the response JSON
/// @param blocks - its content blocks
fn attach_raw_content(raw: &Value, blocks: Value) -> Value {
    let mut map = raw.as_object().cloned().unwrap_or_else(Map::new);
    map.insert(RAW_CONTENT_KEY.into(), blocks);
    Value::Object(map)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_tool_results_into_one_user_message() {
        let mut assistant = Message::new(Role::Assistant, "thinking");
        assistant.tool_calls = vec![ToolCall { id: "a".into(), name: "bash".into(), arguments: json!({"command": "ls"}) }, ToolCall { id: "b".into(), name: "bash".into(), arguments: json!({"command": "pwd"}) }];
        let messages = vec![Message::system("sys"), Message::user("task"), assistant, Message::tool("a", "out1"), Message::tool("b", "out2")];
        let converted = convert_messages(&messages);
        assert_eq!(converted.as_array().unwrap().len(), 3);
        assert_eq!(converted[2]["content"].as_array().unwrap().len(), 2);
        assert_eq!(converted[1]["content"][1]["type"], "tool_use");
    }

    #[test]
    fn sends_images_in_user_messages_and_tool_results() {
        let image = ImageData { media_type: "image/jpeg".into(), data: "QUJD".into(), width: 2, height: 2, source: "a.jpg".into() };
        let mut assistant = Message::new(Role::Assistant, "");
        assistant.tool_calls = vec![ToolCall { id: "t".into(), name: "shot".into(), arguments: json!({}) }];
        let messages = vec![Message::user("what is this").with_images(vec![image.clone()]), assistant, Message::tool("t", "screenshot").with_images(vec![image])];
        let sent = convert_messages(&messages);
        assert_eq!(sent[0]["content"][0]["type"], "image");
        assert_eq!(sent[0]["content"][0]["source"]["media_type"], "image/jpeg");
        assert_eq!(sent[0]["content"][1]["text"], "what is this");
        let result = &sent[2]["content"][0];
        assert_eq!(result["type"], "tool_result");
        assert_eq!(result["content"][0]["text"], "screenshot");
        assert_eq!(result["content"][1]["source"]["data"], "QUJD");
    }

    #[test]
    fn marks_the_task_and_the_newest_message_for_the_cache() {
        let mut assistant = Message::new(Role::Assistant, "");
        assistant.tool_calls = vec![ToolCall { id: "a".into(), name: "bash".into(), arguments: json!({"command": "ls"}) }];
        let sent = with_message_breakpoints(convert_messages(&[Message::user("task"), assistant, Message::tool("a", "out")]), &[0]);
        assert_eq!(sent[0]["content"][0]["cache_control"]["type"], "ephemeral");
        assert!(sent[1]["content"][0].get("cache_control").is_none());
        assert_eq!(sent[2]["content"][0]["cache_control"]["type"], "ephemeral");
    }

    #[test]
    fn marks_the_end_of_the_masked_part_for_the_cache() {
        let call = |id: &str| {
            let mut assistant = Message::new(Role::Assistant, "");
            assistant.tool_calls = vec![ToolCall { id: id.into(), name: "bash".into(), arguments: json!({"command": "cat x"}) }];
            assistant
        };
        let masked = |id: &str| Message::tool(id, "[Output removed]").with_extra(json!({"masked": true}));
        let messages = vec![Message::user("task"), call("a"), masked("a"), call("b"), masked("b"), call("c"), Message::tool("c", "out"), call("d"), Message::tool("d", "out")];
        assert_eq!(masked_prefix_end(&messages), Some(4), "the user message with the result of b");
        let small = vec![Message::user("task"), call("a"), Message::tool("a", "ok"), call("b"), masked("b"), call("c"), Message::tool("c", "out")];
        assert_eq!(masked_prefix_end(&small), Some(4), "a short output before the masked one does not move the end back");
        let sent = with_message_breakpoints(convert_messages(&messages), &[masked_prefix_end(&messages).unwrap()]);
        let marked: Vec<usize> = (0..sent.as_array().unwrap().len()).filter(|&i| sent[i]["content"].as_array().unwrap().last().unwrap().get("cache_control").is_some()).collect();
        assert_eq!(marked, vec![4, 8]);
        let unmasked = vec![Message::user("task"), call("a"), Message::tool("a", "out")];
        assert_eq!(masked_prefix_end(&unmasked), None);
    }

    #[test]
    fn splits_the_session_lines_off_the_system_prompt() {
        let (fixed, session) = split_session_lines("rules

<system_information>
Working directory: C:/a
</system_information>");
        assert_eq!(fixed, "rules
");
        assert!(session.starts_with("<system_information>"));
        assert_eq!(split_session_lines("no marker"), ("no marker", ""));
    }

    #[test]
    fn parses_tool_use_and_maps_stop_reasons() {
        let raw = json!({"content": [{"type": "text", "text": "ok"}, {"type": "tool_use", "id": "t1", "name": "bash", "input": {"command": "ls"}}], "stop_reason": "tool_use", "usage": {"input_tokens": 10, "output_tokens": 5}});
        let parsed = parse_response(&raw);
        assert_eq!(parsed.tool_calls.len(), 1);
        assert_eq!(parsed.finish_reason, "tool_calls");
        assert_eq!(parsed.usage.input_tokens, 10);
    }
}
