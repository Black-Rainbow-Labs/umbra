//! Any server that speaks the OpenAI Chat Completions API (`POST /chat/completions`): OpenAI,
//! OpenRouter, llama.cpp's `llama-server`, Ollama, vLLM and others.

use std::time::{Duration, Instant};

use serde_json::{json, Value};

use super::credentials::api_key;
use super::pricing::{cost_of, price_for};
use super::{apply_extra_body, is_overflow_text, retry_count, with_retries, DeltaSink, Provider, ProviderError, ReplyKind, ToolSpec};
use crate::models::config::ProviderConfig;
use crate::models::message::{Message, Role, ToolCall};
use crate::models::model_response::{ModelResponse, ReplyDelta, Usage};
use crate::models::image::ImageData;
use crate::utils::http::{get_text, http_agent, is_success, post_json_interruptible, post_stream, StreamEvent};
use crate::utils::tokens::known_context_window;

/// A model behind an OpenAI compatible endpoint.
pub struct OpenAiProvider {
    config: ProviderConfig,
    model: String,
    agent: ureq::Agent,
    /// What the next requests are, for the reply limit.
    kind: ReplyKind,
    /// True when the last request was sent with the reply limit.
    limited: bool,
    /// True after a cut reply that had no reasoning: the model does not think, so the limit only
    /// costs requests, and it is not sent again this session.
    limit_dropped: bool,
    /// True once the current turn has changed a file, for `reasoning_budget_after_change`.
    changed: bool,
}

impl OpenAiProvider {
    /// Builds the provider.
    /// @param config - the provider settings, including `base_url`
    /// @param model - the model id the server expects
    pub fn new(config: ProviderConfig, model: &str) -> Self {
        OpenAiProvider { config, model: model.to_string(), agent: http_agent(1800), kind: ReplyKind::Normal, limited: false, limit_dropped: false, changed: false }
    }

    /// How many of the last assistant replies keep their reasoning: from the batch floor of
    /// `reasoning_floor_tokens` (E47), else `reasoning_history` when only that is set, else the
    /// floor at `DEFAULT_REASONING_FLOOR_TOKENS`. A floor of 0 keeps every reply's reasoning (None).
    /// With `reasoning_floor_elide_chars` (E47b), the argument text a floor move would cut counts
    /// toward the floor too, at 4 characters a token.
    /// @param messages - the conversation
    fn kept_reasoning(&self, messages: &[Message]) -> Option<usize> {
        let tokens = match (self.config.reasoning_floor_tokens, self.config.reasoning_history) {
            (Some(tokens), _) => tokens,
            (None, Some(keep)) => return Some(keep),
            (None, None) => DEFAULT_REASONING_FLOOR_TOKENS,
        };
        if tokens == 0 {
            return None;
        }
        let elide = self.config.reasoning_floor_elide_chars;
        let replies: Vec<(u64, u64)> = messages.iter().filter(|m| m.role == Role::Assistant).map(|m| {
            let (reasoning, prompt) = reply_usage(m);
            (reasoning + elide.map_or(0, |limit| long_argument_chars(m, limit) as u64 / 4), prompt)
        }).collect();
        let floor = reasoning_floor(&replies, tokens, self.config.reasoning_floor_share.unwrap_or(0.15), self.config.reasoning_floor_keep.unwrap_or(2));
        Some(replies.len() - floor)
    }

    /// Builds the request body.
    /// @param messages - the conversation
    /// @param tools - the tools offered to the model
    fn request_body(&self, messages: &[Message], tools: &[ToolSpec]) -> Value {
        let mut body = json!({ "model": self.model, "messages": convert_messages_floor(messages, self.config.send_reasoning.unwrap_or(true), self.kept_reasoning(messages), self.config.reasoning_floor_tokens.and(self.config.reasoning_floor_elide_chars)) });
        if self.streaming() {
            body["stream"] = json!(true);
            body["stream_options"] = json!({ "include_usage": true });
        }
        if !tools.is_empty() {
            body["tools"] = Value::Array(tools.iter().map(|t| json!({ "type": "function", "function": { "name": t.name, "description": t.description, "parameters": t.input_schema } })).collect());
        }
        if let Some(max_tokens) = self.reply_max_tokens() {
            body["max_tokens"] = json!(max_tokens);
        }
        if let Some(temperature) = self.config.temperature {
            body["temperature"] = json!(temperature);
        }
        if self.config.preserve_thinking.unwrap_or_else(|| is_local_url(&self.config.base_url)) {
            body["chat_template_kwargs"] = json!({ "preserve_thinking": true });
        }
        if let Some(enable) = thinking_for(self.config.thinking.as_deref(), messages).or_else(|| (self.resend_without_thinking() || self.kind == ReplyKind::AfterCheck).then_some(false)) {
            if !body["chat_template_kwargs"].is_object() {
                body["chat_template_kwargs"] = json!({});
            }
            body["chat_template_kwargs"]["enable_thinking"] = json!(enable);
        }
        if let Some((field, budget)) = self.reasoning_budget(&body) {
            body[field] = json!(budget);
        }
        apply_extra_body(&mut body, &self.config);
        body
    }

    /// The reasoning budget field and value for this request (E33): sent on agent replies when
    /// `reasoning_budget` is set, never on a compaction summary or a session title, never when the
    /// request turns thinking off, and only when it is below the `max_tokens` being sent. Once the
    /// turn has changed a file, `reasoning_budget_after_change` is used when it is set.
    /// @param body - the request body built so far, with `max_tokens` and `chat_template_kwargs`
    fn reasoning_budget(&self, body: &Value) -> Option<(String, u32)> {
        let base = self.config.reasoning_budget.filter(|b| *b > 0)?;
        let after = self.config.reasoning_budget_after_change.filter(|b| *b > 0 && self.changed);
        let budget = after.unwrap_or(base);
        let thinking_off = self.config.thinking.as_deref() == Some("off") || body["chat_template_kwargs"]["enable_thinking"] == json!(false);
        let below_limit = body["max_tokens"].as_u64().is_none_or(|limit| u64::from(budget) < limit);
        if self.kind == ReplyKind::Summary || thinking_off || !below_limit {
            return None;
        }
        Some((budget_field(&self.config).to_string(), budget))
    }

    /// The `max_tokens` to send: the reply limit for an ordinary step when one is set, otherwise
    /// `max_tokens`, or 16,000 for a server on this machine.
    fn reply_max_tokens(&self) -> Option<u32> {
        let normal = self.config.max_tokens.or_else(|| is_local_url(&self.config.base_url).then_some(LOCAL_MAX_TOKENS));
        match (self.kind, self.reply_limit()) {
            (ReplyKind::Normal, Some(limit)) => Some(normal.map_or(limit, |n| n.min(limit))),
            _ => normal,
        }
    }

    /// The reply limit in use: `reply_limit` when it is set to more than 0, unless `thinking` is
    /// `off`. None after a cut reply with no reasoning in it.
    fn reply_limit(&self) -> Option<u32> {
        if self.limit_dropped || self.config.thinking.as_deref() == Some("off") {
            return None;
        }
        self.config.reply_limit.filter(|limit| *limit > 0)
    }

    /// Drops the reply limit for the rest of the session when a reply cut at it had no reasoning.
    /// @param response - the reply to the request just sent
    fn note_reply(&mut self, response: &ModelResponse) {
        if self.limited && response.finish_reason == "length" && !has_reasoning(response) {
            self.limit_dropped = true;
        }
    }

    /// True for the step after a cut reply when `reply_limit_resend` is not `thinking_on`.
    fn resend_without_thinking(&self) -> bool {
        self.kind == ReplyKind::ResendAfterCut && self.config.reply_limit.is_some_and(|limit| limit > 0) && self.config.reply_limit_resend.as_deref() != Some("thinking_on")
    }

    /// Returns true when replies are streamed, which is the default.
    fn streaming(&self) -> bool {
        self.config.stream.unwrap_or(true)
    }

    /// Builds the request headers.
    fn headers(&self) -> Vec<(String, String)> {
        let mut headers: Vec<(String, String)> = Vec::new();
        if let Some(key) = api_key(&self.config) {
            headers.push(("authorization".into(), format!("Bearer {key}")));
        }
        headers.extend(self.config.headers.iter().map(|(k, v)| (k.clone(), v.clone())));
        headers
    }

    /// Sends one request and parses the reply. Both ways of sending give up as soon as Ctrl+C
    /// is pressed.
    /// @param body - the request body
    /// @param sink - receives the pieces of a streamed reply
    fn send(&self, body: &Value, sink: &mut DeltaSink) -> Result<ModelResponse, ProviderError> {
        sink.start_attempt();
        let url = format!("{}/chat/completions", self.config.base_url.trim_end_matches('/'));
        let started = Instant::now();
        let sent = if self.streaming() { self.send_streaming(&url, body, started, sink) } else { self.send_whole(&url, body).map(|raw| (raw, None)) };
        let (raw, first_token) = sent.map_err(|error| error.naming_host(&url))?;
        if let Some(error) = raw.get("error").filter(|e| !e.is_null()) {
            if is_overflow_text(&error.to_string()) {
                return Err(ProviderError { message: format!("server error: {error}"), retryable: false, context_overflow: true, interrupted: false });
            }
            return Err(ProviderError::network(format!("server error: {error}")));
        }
        let mut response = parse_response(&raw);
        response.cost = cost_of(&response.usage, price_for(&self.model, &self.config));
        response.timing = call_timing(started.elapsed(), first_token);
        Ok(response)
    }
}

impl OpenAiProvider {
    /// Sends a request without streaming and returns the reply JSON.
    /// @param url - the endpoint
    /// @param body - the request body
    fn send_whole(&self, url: &str, body: &Value) -> Result<Value, ProviderError> {
        let reply = post_json_interruptible(&self.agent, url, &self.headers(), body).map_err(ProviderError::from_request)?;
        if !is_success(reply.status) {
            return Err(ProviderError::from_status(reply.status, &reply.body));
        }
        serde_json::from_str(&reply.body).map_err(|e| ProviderError::fatal(format!("bad JSON from {url}: {e}")))
    }

    /// Sends a streaming request and joins the chunks into the JSON a whole reply would have had.
    /// Also returns how long after `started` the first content, reasoning or tool call text came.
    /// On Ctrl+C the stream is dropped, which closes the connection at the next chunk.
    /// @param url - the endpoint
    /// @param body - the request body
    /// @param started - when the call began
    /// @param sink - receives each piece of text and reasoning as it arrives
    fn send_streaming(&self, url: &str, body: &Value, started: Instant, sink: &mut DeltaSink) -> Result<(Value, Option<Duration>), ProviderError> {
        let stream = post_stream(&self.agent, url, &self.headers(), body);
        let mut status = 0;
        let mut assembler = StreamAssembler { started: Some(started), ..Default::default() };
        loop {
            match stream.next().map_err(ProviderError::from_request)? {
                StreamEvent::Start(code, _) => status = code,
                StreamEvent::ErrorBody(text) => return Err(ProviderError::from_status(status, &text)),
                StreamEvent::Line(line) => {
                    assembler.push_line(&line);
                    sink.send(assembler.take_deltas());
                }
                StreamEvent::End => break,
                StreamEvent::Failed(message) => return Err(ProviderError::network(format!("the stream from {url} broke: {message}"))),
            }
        }
        let first_token = assembler.first_token;
        let raw = assembler.finish().map_err(|e| ProviderError::fatal(format!("bad reply from {url}: {e}")))?;
        Ok((raw, first_token))
    }
}

/// Builds the timing record of one call, kept in the trajectory so a run's speed can be read
/// without a proxy. The server's own `timings` object, which shows its prompt cache, stays in
/// the raw reply (`extra.response.timings`) and is not copied here, because the copy added
/// about 300 bytes to every step of the session journal and the trajectory.
/// @param total - how long the whole call took
/// @param first_token - how long until the first content, reasoning or tool call text, if streamed
fn call_timing(total: Duration, first_token: Option<Duration>) -> Value {
    let mut timing = json!({ "total_ms": total.as_millis() as u64 });
    if let Some(first) = first_token {
        timing["first_token_ms"] = json!(first.as_millis() as u64);
    }
    timing
}

impl Provider for OpenAiProvider {
    /// Sends the conversation, retrying rate limits, server errors and network failures.
    /// @param messages - the conversation
    /// @param tools - the tools offered to the model
    /// @param on_delta - receives each piece of a streamed reply
    fn complete_streaming(&mut self, messages: &[Message], tools: &[ToolSpec], on_delta: &mut dyn FnMut(ReplyDelta)) -> Result<ModelResponse, ProviderError> {
        let body = self.request_body(messages, tools);
        self.limited = self.kind == ReplyKind::Normal && self.reply_limit().is_some();
        let mut sink = DeltaSink::new(on_delta);
        let response = with_retries(retry_count(&self.config), || self.send(&body, &mut sink))?;
        self.note_reply(&response);
        Ok(response)
    }

    /// The model id.
    fn model_name(&self) -> &str {
        &self.model
    }

    /// Remembers what the next requests are, for the reply limit.
    /// @param kind - normal, a resend after a cut reply, or a compaction summary
    fn set_reply_kind(&mut self, kind: ReplyKind) {
        self.kind = kind;
    }

    /// Remembers whether the current turn has changed a file, for the budget after a change.
    /// @param changed - true once a file has changed in this turn
    fn set_files_changed(&mut self, changed: bool) {
        self.changed = changed;
    }

    /// True when the last request was sent with the reply limit.
    fn reply_limited(&self) -> bool {
        self.limited
    }

    /// The settings recorded in the trajectory.
    fn describe(&self) -> Value {
        json!({ "provider": "openai", "model_name": self.model, "base_url": self.config.base_url })
    }

    /// The window from the built in table for known models. Otherwise the server is asked: a
    /// llama.cpp or NInfer server on this machine reports `n_ctx` at `/props`, and vLLM,
    /// llama.cpp and OpenRouter list a size for each model at `/models`.
    fn context_window(&mut self) -> Option<u64> {
        if let Some(window) = self.config.context_window.filter(|w| *w > 0) {
            return Some(window);
        }
        if let Some(window) = known_context_window(&self.model) {
            return Some(window);
        }
        let base = self.config.base_url.trim_end_matches('/');
        let agent = http_agent(10);
        let headers = self.headers();
        if is_local_url(base) {
            let props_url = format!("{}/props", base.trim_end_matches("/v1"));
            if let Some(window) = fetch_json(&agent, &props_url, &headers).as_ref().and_then(window_from_props) {
                return Some(window);
            }
        }
        fetch_json(&agent, &format!("{base}/models"), &headers).and_then(|models| window_from_models(&models, &self.model))
    }
}

/// Decides `enable_thinking` for one request from the `thinking` setting: `on`, `off`, or
/// `first`, which thinks only when the newest message is the person's (the first request of a
/// turn). None sends nothing.
/// @param setting - the provider's `thinking` setting
/// @param messages - the conversation
fn thinking_for(setting: Option<&str>, messages: &[Message]) -> Option<bool> {
    match setting? {
        "on" => Some(true),
        "off" => Some(false),
        "first" => Some(messages.iter().rev().find(|m| m.role != Role::Exit).is_some_and(|m| m.role == Role::User && m.tool_call_id.is_none())),
        _ => None,
    }
}

/// The request field that carries the reasoning budget: `reasoning_budget_field`, or NInfer's
/// `thinking_budget` when it is empty.
/// @param config - the provider settings
fn budget_field(config: &ProviderConfig) -> &str {
    config.reasoning_budget_field.as_deref().filter(|f| !f.is_empty()).unwrap_or("thinking_budget")
}

/// Refuses a `reasoning_budget` at or above the reply's `max_tokens` (or 16,000 for a server on
/// this machine), because the server rejects such a request. Called when the provider is built,
/// so the error names both values at startup.
/// @param name - the provider's name in the config
/// @param config - the provider settings
pub fn check_reasoning_budget(name: &str, config: &ProviderConfig) -> anyhow::Result<()> {
    let limit = config.max_tokens.or_else(|| is_local_url(&config.base_url).then_some(LOCAL_MAX_TOKENS));
    for (key, value) in [("reasoning_budget", config.reasoning_budget), ("reasoning_budget_after_change", config.reasoning_budget_after_change)] {
        let Some(budget) = value.filter(|b| *b > 0) else { continue };
        if let Some(limit) = limit.filter(|limit| budget >= *limit) {
            anyhow::bail!("providers.{name}.{key} is {budget}, which is not below max_tokens {limit}. Set {key} below max_tokens, or leave it unset");
        }
    }
    Ok(())
}

/// The reply length limit sent to a server on this machine when `max_tokens` is not set. Without
/// it the server's own default applies (8192 on llama.cpp), and a thinking model can spend all of
/// it on reasoning, so the reply is cut off with no text or tool call in it.
const LOCAL_MAX_TOKENS: u32 = 16000;

/// Returns true when a reply has reasoning: reasoning tokens in its usage, or reasoning text in
/// the raw message.
/// @param response - the model reply
fn has_reasoning(response: &ModelResponse) -> bool {
    let message = &response.raw["choices"][0]["message"];
    let text = |key: &str| message[key].as_str().is_some_and(|s| !s.trim().is_empty());
    response.usage.reasoning_tokens > 0 || text("reasoning_content") || text("reasoning")
}

/// Returns true for a server on this machine.
/// @param url - the base URL
fn is_local_url(url: &str) -> bool {
    ["://localhost", "://127.0.0.1", "://[::1]", "://0.0.0.0"].iter().any(|host| url.contains(host))
}

/// GETs a URL and parses the reply as JSON. Any failure gives None.
/// @param agent - the HTTP agent
/// @param url - the endpoint
/// @param headers - request headers
fn fetch_json(agent: &ureq::Agent, url: &str, headers: &[(String, String)]) -> Option<Value> {
    let reply = get_text(agent, url, headers).ok()?;
    if reply.status != 200 {
        return None;
    }
    serde_json::from_str(&reply.body).ok()
}

/// Reads the context size from a llama.cpp `/props` reply.
/// @param props - the reply JSON
fn window_from_props(props: &Value) -> Option<u64> {
    props["n_ctx"].as_u64().or_else(|| props["default_generation_settings"]["n_ctx"].as_u64()).filter(|n| *n > 0)
}

/// Finds the model in a `/models` reply and reads its context size. A server that lists one
/// model is taken to be serving it, whatever name the run used.
/// @param models - the reply JSON
/// @param model - the model id the run sends
fn window_from_models(models: &Value, model: &str) -> Option<u64> {
    let list = models["data"].as_array()?;
    let entry = list.iter().find(|m| m["id"] == model).or(if list.len() == 1 { list.first() } else { None })?;
    ["max_model_len", "context_length", "context_window"].iter().find_map(|key| entry[*key].as_u64()).or_else(|| entry["meta"]["n_ctx_train"].as_u64()).filter(|n| *n > 0)
}

/// The reasoning floor when `reasoning_floor_tokens` and `reasoning_history` are both unset
/// (task-2766, E47: long set prompt tokens a cell 29% lower with no pass lost).
pub const DEFAULT_REASONING_FLOOR_TOKENS: u64 = 2000;

/// The text that introduces images returned by tools. A `tool` message can only hold text, so
/// the images go in a user message after the step's last tool result.
pub const TOOL_IMAGES_TEXT: &str = "Images returned by the tools above:";

/// The reasoning tokens and the prompt tokens the server reported for one assistant reply, from
/// the reply kept in `extra.response`; 0 when they are missing.
/// @param message - an assistant reply
fn reply_usage(message: &Message) -> (u64, u64) {
    let usage = &message.extra["response"]["usage"];
    (usage["completion_tokens_details"]["reasoning_tokens"].as_u64().unwrap_or(0), usage["prompt_tokens"].as_u64().unwrap_or(0))
}

/// Replays the batch floor rule over the replies so far (E47) and returns the index of the first
/// reply that keeps its reasoning. Before request j (the one that makes reply j), the floor moves
/// to j minus `keep` when the reasoning of the replies from the floor up to there is at least
/// `tokens` and at least `share` of the prompt of request j minus 1. Only numbers known before each
/// request are used, so every earlier request is rebuilt exactly as it was sent.
/// @param replies - each reply's reasoning tokens and prompt tokens, in order
/// @param tokens - the fewest reasoning tokens that move the floor
/// @param share - the least share of the last prompt they must be
/// @param keep - the last replies that always keep their reasoning
pub fn reasoning_floor(replies: &[(u64, u64)], tokens: u64, share: f64, keep: usize) -> usize {
    let mut floor = 0;
    for request in 1..=replies.len() {
        let upto = request.saturating_sub(keep);
        if upto <= floor {
            continue;
        }
        let dropped: u64 = replies[floor..upto].iter().map(|(reasoning, _)| reasoning).sum();
        let last_prompt = replies[request - 1].1 as f64;
        if dropped >= tokens && dropped as f64 >= share * last_prompt {
            floor = upto;
        }
    }
    floor
}

/// Converts the history into Chat Completions messages.
/// @param messages - the conversation
/// @param send_reasoning - send each assistant reply's reasoning text back to the server
pub fn convert_messages(messages: &[Message], send_reasoning: bool) -> Value {
    convert_messages_keeping(messages, send_reasoning, None)
}

/// Converts the history into Chat Completions messages, sending reasoning text only with the
/// last `keep` assistant replies when `keep` is set (E45).
/// @param messages - the conversation
/// @param send_reasoning - send assistant replies' reasoning text back to the server
/// @param keep - how many of the last assistant replies keep their reasoning, or None for all
pub fn convert_messages_keeping(messages: &[Message], send_reasoning: bool, keep: Option<usize>) -> Value {
    convert_messages_floor(messages, send_reasoning, keep, None)
}

/// Converts the history into Chat Completions messages. Replies before the last `keep` lose their
/// reasoning text and, when `elide` is set, every tool call argument string longer than `elide`
/// characters is cut to its first line and a note (E47b).
/// @param messages - the conversation
/// @param send_reasoning - send assistant replies' reasoning text back
/// @param keep - how many of the last assistant replies keep their reasoning, or None for all
/// @param elide - the longest argument string sent whole in a reply before the last `keep`, or None
pub fn convert_messages_floor(messages: &[Message], send_reasoning: bool, keep: Option<usize>, elide: Option<usize>) -> Value {
    let replies = messages.iter().filter(|m| m.role == Role::Assistant).count();
    let first_kept = keep.map_or(0, |keep| replies.saturating_sub(keep));
    let mut reply_index = 0;
    let mut converted = Vec::new();
    let mut tool_images: Vec<&ImageData> = Vec::new();
    for message in messages.iter().filter(|m| m.role != Role::Exit) {
        let before_floor = message.role == Role::Assistant && reply_index < first_kept;
        let send_reasoning = send_reasoning && !before_floor;
        if message.role == Role::Assistant {
            reply_index += 1;
        }
        let shortened;
        let sent = match elide.filter(|_| before_floor) {
            Some(limit) => {
                shortened = with_short_calls(message, limit);
                &shortened
            }
            None => message,
        };
        if message.role != Role::Tool && !tool_images.is_empty() {
            converted.push(user_with_images(TOOL_IMAGES_TEXT, &std::mem::take(&mut tool_images)));
        }
        if message.role == Role::Tool {
            tool_images.extend(message.images.iter());
        }
        converted.push(convert_message(sent, send_reasoning));
    }
    if !tool_images.is_empty() {
        converted.push(user_with_images(TOOL_IMAGES_TEXT, &tool_images));
    }
    Value::Array(converted)
}

/// Copies an assistant reply with every tool call argument string longer than `limit` characters
/// cut to its first line (at most 200 characters) and a note saying how much was left out.
/// @param message - an assistant reply
/// @param limit - the longest argument string kept whole
fn with_short_calls(message: &Message, limit: usize) -> Message {
    let mut copy = message.clone();
    for call in &mut copy.tool_calls {
        call.arguments = short_argument(&call.arguments, limit);
    }
    copy
}

/// The characters a floor move would cut from a reply's tool call arguments: every argument string
/// longer than `limit` characters counts in full.
/// @param message - an assistant reply
/// @param limit - the longest string kept whole
fn long_argument_chars(message: &Message, limit: usize) -> usize {
    /// Adds the long strings of one value. @param value - the argument value @param limit - the longest string kept whole
    fn of(value: &Value, limit: usize) -> usize {
        match value {
            Value::String(text) => Some(text.chars().count()).filter(|n| *n > limit).unwrap_or(0),
            Value::Object(map) => map.values().map(|item| of(item, limit)).sum(),
            Value::Array(items) => items.iter().map(|item| of(item, limit)).sum(),
            _ => 0,
        }
    }
    message.tool_calls.iter().map(|call| of(&call.arguments, limit)).sum()
}

/// Cuts every string in a tool call argument value that is longer than `limit` characters to its
/// first line (at most 200 characters) and a note.
/// @param value - the argument value
/// @param limit - the longest string kept whole
pub fn short_argument(value: &Value, limit: usize) -> Value {
    match value {
        Value::String(text) if text.chars().count() > limit => {
            let first: String = text.lines().next().unwrap_or("").chars().take(200).collect();
            let left = text.chars().count() - first.chars().count();
            Value::String(format!("{first}
[{left} more characters of this earlier call are left out of the history]"))
        }
        Value::Object(map) => Value::Object(map.iter().map(|(key, item)| (key.clone(), short_argument(item, limit))).collect()),
        Value::Array(items) => Value::Array(items.iter().map(|item| short_argument(item, limit)).collect()),
        other => other.clone(),
    }
}

/// Builds a user message whose content is the images, then the text.
/// @param text - the text part
/// @param images - the images
fn user_with_images(text: &str, images: &[&ImageData]) -> Value {
    let mut parts: Vec<Value> = images.iter().map(|image| json!({ "type": "image_url", "image_url": { "url": image.data_url() } })).collect();
    parts.push(json!({ "type": "text", "text": text }));
    json!({ "role": "user", "content": parts })
}

/// Converts one message. Tool call arguments are sent as JSON text, as the API requires. An
/// assistant reply gets back the reasoning text the server streamed for it, byte for byte and
/// under the field name the server used, so the server renders the turn exactly as it generated
/// it and its prompt cache matches past that turn.
/// @param message - one history entry
/// @param send_reasoning - send the reply's reasoning text back
fn convert_message(message: &Message, send_reasoning: bool) -> Value {
    match message.role {
        Role::System => json!({ "role": "system", "content": message.content }),
        Role::User | Role::Exit if !message.images.is_empty() => user_with_images(&message.content, &message.images.iter().collect::<Vec<_>>()),
        Role::User | Role::Exit => json!({ "role": "user", "content": message.content }),
        Role::Tool => json!({ "role": "tool", "tool_call_id": message.tool_call_id.clone().unwrap_or_default(), "content": message.content }),
        Role::Assistant => {
            let mut out = json!({ "role": "assistant", "content": message.content });
            if let Some((key, text)) = message.reasoning().filter(|_| send_reasoning) {
                out[key] = json!(text);
            }
            if !message.tool_calls.is_empty() {
                out["tool_calls"] = Value::Array(message.tool_calls.iter().map(tool_call_json).collect());
            }
            out
        }
    }
}

/// Encodes one tool call in the Chat Completions shape.
/// @param call - the tool call
fn tool_call_json(call: &ToolCall) -> Value {
    let arguments = match &call.arguments {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    };
    json!({ "id": call.id, "type": "function", "function": { "name": call.name, "arguments": arguments } })
}

/// Reads the reply. Tool call arguments that are not valid JSON are kept as a string, so the
/// action parser can tell the model what was wrong.
/// @param raw - the response JSON
pub fn parse_response(raw: &Value) -> ModelResponse {
    let choice = &raw["choices"][0];
    let message = &choice["message"];
    let tool_calls = message["tool_calls"].as_array().map(|calls| calls.iter().enumerate().map(|(i, c)| parse_tool_call(i, c)).collect()).unwrap_or_default();
    let usage = &raw["usage"];
    let cached = usage["prompt_tokens_details"]["cached_tokens"].as_u64().unwrap_or(0);
    let usage = Usage {
        input_tokens: usage["prompt_tokens"].as_u64().unwrap_or(0).saturating_sub(cached),
        output_tokens: usage["completion_tokens"].as_u64().unwrap_or(0),
        cache_read_tokens: cached,
        cache_write_tokens: 0,
        reasoning_tokens: usage["completion_tokens_details"]["reasoning_tokens"].as_u64().unwrap_or(0),
    };
    ModelResponse { content: message["content"].as_str().unwrap_or("").to_string(), tool_calls, finish_reason: choice["finish_reason"].as_str().unwrap_or("").to_string(), usage, cost: 0.0, raw: raw.clone(), timing: Value::Null }
}

/// Reads one tool call, giving it an id when the server sent none.
/// @param index - the call's position, used for a missing id
/// @param call - the tool call JSON
fn parse_tool_call(index: usize, call: &Value) -> ToolCall {
    let text = call["function"]["arguments"].as_str().unwrap_or("{}");
    let arguments = serde_json::from_str::<Value>(text).unwrap_or_else(|_| Value::String(text.to_string()));
    let id = call["id"].as_str().filter(|s| !s.is_empty()).map(String::from).unwrap_or_else(|| format!("call_{index}"));
    ToolCall { id, name: call["function"]["name"].as_str().unwrap_or("").to_string(), arguments }
}

/// One tool call being put together from stream chunks.
#[derive(Default)]
struct PartialCall {
    id: String,
    name: String,
    arguments: String,
    /// Sent on as `ReplyDelta::ToolCall`.
    announced: bool,
}

impl PartialCall {
    /// The whole call, once its arguments are a complete JSON object. Nothing can follow the brace that
    /// closes an object, so the call does not change any more.
    /// @param index - the call's position, used for a missing id
    fn whole(&self, index: usize) -> Option<ToolCall> {
        if self.name.is_empty() || !self.arguments.trim_end().ends_with('}') {
            return None;
        }
        let arguments = serde_json::from_str::<Value>(&self.arguments).ok().filter(Value::is_object)?;
        let id = if self.id.is_empty() { format!("call_{index}") } else { self.id.clone() };
        Some(ToolCall { id, name: self.name.clone(), arguments })
    }
}

/// Joins the chunks of a streamed Chat Completions reply into the JSON of a whole reply, so the
/// same `parse_response` reads both. A server that ignored `stream` and sent plain JSON is
/// handled too.
#[derive(Default)]
struct StreamAssembler {
    content: String,
    reasoning: String,
    /// `reasoning_content` or `reasoning`, whichever the server streamed first.
    reasoning_key: Option<&'static str>,
    calls: Vec<PartialCall>,
    finish_reason: Value,
    usage: Value,
    /// The server's `timings` object (llama.cpp and NInfer send one with the last chunk).
    timings: Value,
    /// When the request was sent, and how long after that the first text arrived.
    started: Option<Instant>,
    first_token: Option<Duration>,
    error: Value,
    id: Value,
    model: Value,
    saw_data: bool,
    plain: String,
    /// The pieces read since `take_deltas` was last called.
    deltas: Vec<ReplyDelta>,
}

impl StreamAssembler {
    /// Takes one line of the event stream. Lines that are not `data:` lines are kept in case the
    /// whole reply was plain JSON.
    /// @param line - one line, without its line ending
    fn push_line(&mut self, line: &str) {
        let Some(payload) = line.strip_prefix("data:") else {
            self.plain.push_str(line);
            self.plain.push('\n');
            return;
        };
        self.saw_data = true;
        let payload = payload.trim();
        if payload == "[DONE]" || payload.is_empty() {
            return;
        }
        if let Ok(chunk) = serde_json::from_str::<Value>(payload) {
            self.push_chunk(&chunk);
        }
    }

    /// Adds one chunk's deltas.
    /// @param chunk - one parsed `data:` payload
    fn push_chunk(&mut self, chunk: &Value) {
        if chunk.get("error").is_some_and(|e| !e.is_null()) {
            self.error = chunk["error"].clone();
        }
        for (key, slot) in [("id", &mut self.id), ("model", &mut self.model)] {
            if slot.is_null() && chunk[key].is_string() {
                *slot = chunk[key].clone();
            }
        }
        if chunk["usage"].is_object() {
            self.usage = chunk["usage"].clone();
        }
        if chunk["timings"].is_object() {
            self.timings = chunk["timings"].clone();
        }
        for choice in chunk["choices"].as_array().into_iter().flatten() {
            if !choice["finish_reason"].is_null() {
                self.finish_reason = choice["finish_reason"].clone();
            }
            let delta = &choice["delta"];
            self.note_first_token(delta);
            self.push_reasoning_delta(delta);
            if let Some(text) = delta["content"].as_str().filter(|text| !text.is_empty()) {
                self.content.push_str(text);
                self.deltas.push(ReplyDelta::Text(text.to_string()));
            }
            for (position, call) in delta["tool_calls"].as_array().into_iter().flatten().enumerate() {
                self.push_call_delta(call, position);
            }
        }
    }

    /// Returns the pieces of text and reasoning read since the last call.
    fn take_deltas(&mut self) -> Vec<ReplyDelta> {
        std::mem::take(&mut self.deltas)
    }

    /// Records the time of the first delta that carries content, reasoning or a tool call.
    /// @param delta - the chunk's `delta` object
    fn note_first_token(&mut self, delta: &Value) {
        if self.first_token.is_some() {
            return;
        }
        let text = ["content", "reasoning_content", "reasoning"].iter().any(|key| delta[*key].as_str().is_some_and(|t| !t.is_empty()));
        if text || delta["tool_calls"].as_array().is_some_and(|calls| !calls.is_empty()) {
            self.first_token = self.started.map(|started| started.elapsed());
        }
    }

    /// Adds one chunk's reasoning text and remembers the field name the server used for it.
    /// @param delta - the chunk's `delta` object
    fn push_reasoning_delta(&mut self, delta: &Value) {
        for key in ["reasoning_content", "reasoning"] {
            if let Some(text) = delta[key].as_str().filter(|text| !text.is_empty()) {
                self.reasoning_key.get_or_insert(key);
                self.reasoning.push_str(text);
                self.deltas.push(ReplyDelta::Thinking(text.to_string()));
                return;
            }
        }
    }

    /// Adds one tool call delta. Calls are matched by `index`, or by position when a server
    /// sends none. A call is sent on as soon as it is complete.
    /// @param call - the delta
    /// @param position - its position in this chunk
    fn push_call_delta(&mut self, call: &Value, position: usize) {
        let index = call["index"].as_u64().map(|i| i as usize).unwrap_or(position);
        while self.calls.len() <= index {
            self.calls.push(PartialCall::default());
        }
        let slot = &mut self.calls[index];
        if let Some(id) = call["id"].as_str().filter(|id| !id.is_empty()) {
            slot.id = id.to_string();
        }
        slot.name.push_str(call["function"]["name"].as_str().unwrap_or(""));
        let piece = call["function"]["arguments"].as_str().unwrap_or("");
        slot.arguments.push_str(piece);
        if !slot.announced && piece.contains('}') {
            if let Some(whole) = slot.whole(index) {
                slot.announced = true;
                self.deltas.push(ReplyDelta::ToolCall(whole));
            }
        }
    }

    /// Returns the reply as whole reply JSON.
    fn finish(self) -> Result<Value, String> {
        if !self.saw_data {
            return serde_json::from_str(&self.plain).map_err(|e| format!("neither an event stream nor JSON: {e}"));
        }
        let tool_calls: Vec<Value> = self.calls.iter().map(|c| json!({ "id": c.id, "type": "function", "function": { "name": c.name, "arguments": c.arguments } })).collect();
        let mut message = json!({ "role": "assistant", "content": self.content });
        if !self.reasoning.is_empty() {
            message[self.reasoning_key.unwrap_or("reasoning_content")] = json!(self.reasoning);
        }
        if !tool_calls.is_empty() {
            message["tool_calls"] = Value::Array(tool_calls);
        }
        let mut raw = json!({ "id": self.id, "model": self.model, "object": "chat.completion", "choices": [{ "index": 0, "message": message, "finish_reason": self.finish_reason }], "usage": self.usage, "streamed": true });
        if !self.timings.is_null() {
            raw["timings"] = self.timings;
        }
        if !self.error.is_null() {
            raw["error"] = self.error;
        }
        Ok(raw)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joins_a_streamed_reply_with_tool_call_deltas() {
        let lines = [
            r#"data: {"id":"c1","model":"m","choices":[{"delta":{"role":"assistant","content":""},"finish_reason":null}]}"#,
            r#"data: {"choices":[{"delta":{"reasoning_content":"think"},"finish_reason":null}]}"#,
            r#"data: {"choices":[{"delta":{"content":"Listing."},"finish_reason":null}]}"#,
            "",
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_a","type":"function","function":{"name":"bash","arguments":"{\"comm"}}]},"finish_reason":null}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"and\":\"ls\"}"}}]},"finish_reason":null}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"call_b","function":{"name":"bash","arguments":"{\"command\":\"pwd\"}"}}]},"finish_reason":"tool_calls"}]}"#,
            r#"data: {"choices":[],"usage":{"prompt_tokens":11,"completion_tokens":4,"prompt_tokens_details":{"cached_tokens":3}}}"#,
            "data: [DONE]",
        ];
        let mut assembler = StreamAssembler::default();
        lines.iter().for_each(|l| assembler.push_line(l));
        let written = |id: &str, command: &str| ReplyDelta::ToolCall(ToolCall { id: id.into(), name: "bash".into(), arguments: json!({ "command": command }) });
        assert_eq!(assembler.take_deltas(), vec![ReplyDelta::Thinking("think".into()), ReplyDelta::Text("Listing.".into()), written("call_a", "ls"), written("call_b", "pwd")]);
        let parsed = parse_response(&assembler.finish().unwrap());
        assert_eq!(parsed.content, "Listing.");
        assert_eq!(parsed.tool_calls.len(), 2);
        assert_eq!(parsed.tool_calls[0].id, "call_a");
        assert_eq!(parsed.tool_calls[0].arguments["command"], "ls");
        assert_eq!(parsed.tool_calls[1].arguments["command"], "pwd");
        assert_eq!(parsed.finish_reason, "tool_calls");
        assert_eq!((parsed.usage.input_tokens, parsed.usage.cache_read_tokens, parsed.usage.output_tokens), (8, 3, 4));
        assert_eq!(parsed.raw["choices"][0]["message"]["reasoning_content"], "think");
    }

    #[test]
    fn a_call_is_sent_on_once_and_only_when_its_arguments_are_complete() {
        let mut assembler = StreamAssembler::default();
        let mut found = Vec::new();
        for piece in ["{\"a\":{", "\"b\":\"}\"}", ",\"c\":1", "}", " "] {
            assembler.push_chunk(&json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "function": { "name": if found.is_empty() { "x" } else { "" }, "arguments": piece } }] } }] }));
            found.push(assembler.take_deltas());
        }
        // The name comes with the first piece only, as servers send it.
        assert!(found[0].is_empty() && found[1].is_empty() && found[2].is_empty() && found[4].is_empty());
        assert_eq!(found[3], vec![ReplyDelta::ToolCall(ToolCall { id: "call_0".into(), name: "x".into(), arguments: json!({ "a": { "b": "}" }, "c": 1 }) })]);
    }

    #[test]
    fn keeps_the_server_timings_reasoning_tokens_and_time_to_first_token() {
        let mut assembler = StreamAssembler { started: Some(Instant::now()), ..Default::default() };
        assembler.push_line(r#"data: {"choices":[{"delta":{"role":"assistant"},"finish_reason":null}]}"#);
        assert!(assembler.first_token.is_none(), "a delta with no text is not the first token");
        assembler.push_line(r#"data: {"choices":[{"delta":{"reasoning_content":"hm"},"finish_reason":null}]}"#);
        assert!(assembler.first_token.is_some());
        assembler.push_line(r#"data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"completion_tokens_details":{"reasoning_tokens":3},"prompt_tokens_details":{"cached_tokens":8}},"timings":{"cache_n":8,"prompt_n":2}}"#);
        let first = assembler.first_token;
        let raw = assembler.finish().unwrap();
        let parsed = parse_response(&raw);
        assert_eq!(parsed.usage.reasoning_tokens, 3);
        let timing = call_timing(Duration::from_millis(40), first);
        assert_eq!(raw["timings"]["cache_n"], 8);
        assert!(timing.get("timings").is_none(), "the server timings stay in the raw reply only");
        assert_eq!(timing["total_ms"], 40);
        assert!(timing["first_token_ms"].is_u64());
    }

    #[test]
    fn reads_a_plain_json_reply_when_the_server_ignored_stream() {
        let mut assembler = StreamAssembler::default();
        assembler.push_line(r#"{"choices":[{"message":{"content":"hi"},"finish_reason":"stop"}]}"#);
        assert_eq!(parse_response(&assembler.finish().unwrap()).content, "hi");
    }

    #[test]
    fn sends_user_images_as_parts_and_tool_images_after_the_tool_results() {
        let image = ImageData { media_type: "image/png".into(), data: "QUJD".into(), width: 2, height: 2, source: "a.png".into() };
        let mut assistant = Message::new(Role::Assistant, "");
        assistant.tool_calls = vec![ToolCall { id: "a".into(), name: "shot".into(), arguments: json!({}) }, ToolCall { id: "b".into(), name: "bash".into(), arguments: json!({}) }];
        let messages = vec![Message::user("look").with_images(vec![image.clone()]), assistant, Message::tool("a", "took it").with_images(vec![image]), Message::tool("b", "ok"), Message::user("next")];
        let sent = convert_messages(&messages, true);
        assert_eq!(sent[0]["content"][0]["image_url"]["url"], "data:image/png;base64,QUJD");
        assert_eq!(sent[0]["content"][1]["text"], "look");
        let roles: Vec<&str> = sent.as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
        assert_eq!(roles, vec!["user", "assistant", "tool", "tool", "user", "user"]);
        assert_eq!(sent[2]["content"], "took it");
        assert_eq!(sent[4]["content"][1]["text"], TOOL_IMAGES_TEXT);
        assert_eq!(sent[5]["content"], "next");
    }

    #[test]
    fn reads_context_sizes_from_server_replies() {
        assert_eq!(window_from_props(&json!({"default_generation_settings": {"n_ctx": 32768}})), Some(32768));
        let models = json!({"data": [{"id": "a", "max_model_len": 1000}, {"id": "b", "context_length": 2000}]});
        assert_eq!(window_from_models(&models, "b"), Some(2000));
        assert_eq!(window_from_models(&models, "c"), None);
        assert_eq!(window_from_models(&json!({"data": [{"id": "x", "meta": {"n_ctx_train": 4096}}]}), "qwen"), Some(4096));
    }

    #[test]
    fn sends_the_streamed_reasoning_back_byte_for_byte() {
        let reasoning = "Let me look.\n\n  Two spaces, a tab\t and \u{e9}.\n";
        let lines = [
            format!("data: {}", json!({"choices":[{"delta":{"reasoning_content": &reasoning[..9]},"finish_reason":null}]})),
            format!("data: {}", json!({"choices":[{"delta":{"reasoning_content": &reasoning[9..]},"finish_reason":null}]})),
            format!("data: {}", json!({"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c","function":{"name":"bash","arguments":"{\"command\":\"ls\"}"}}]},"finish_reason":"tool_calls"}]})),
        ];
        let mut assembler = StreamAssembler::default();
        lines.iter().for_each(|l| assembler.push_line(l));
        let response = parse_response(&assembler.finish().unwrap());
        let mut assistant = Message::new(Role::Assistant, response.content.clone());
        assistant.tool_calls = response.tool_calls.clone();
        assistant.extra = json!({ "response": response.raw });
        let sent = convert_messages(&[Message::user("go"), assistant.clone()], true);
        assert_eq!(sent[1]["reasoning_content"].as_str().unwrap(), reasoning);
        assert!(convert_messages(&[assistant.clone()], false)[0].get("reasoning_content").is_none());
        let history = [Message::user("go"), assistant.clone(), Message::user("more"), assistant.clone(), assistant];
        let kept = convert_messages_keeping(&history, true, Some(1));
        assert!(kept[1].get("reasoning_content").is_none() && kept[3].get("reasoning_content").is_none(), "older replies go without their reasoning");
        assert_eq!(kept[4]["reasoning_content"].as_str().unwrap(), reasoning, "the last reply keeps it");
        assert!(convert_messages_keeping(&history, true, Some(0)).as_array().unwrap().iter().all(|m| m.get("reasoning_content").is_none()));
    }

    #[test]
    fn only_long_arguments_before_the_floor_are_cut_to_their_first_line() {
        let body = format!("cat > notes.txt <<'EOF'
{}EOF", "line
".repeat(400));
        let mut old = Message::new(Role::Assistant, "");
        old.tool_calls = vec![ToolCall { id: "a".into(), name: "bash".into(), arguments: json!({ "command": body, "timeout": 30 }) }];
        let mut recent = old.clone();
        recent.tool_calls[0].id = "b".into();
        let messages = vec![Message::user("go"), old, Message::tool("a", "ok"), recent, Message::tool("b", "ok")];
        let sent = convert_messages_floor(&messages, true, Some(1), Some(1500));
        let first: Value = serde_json::from_str(sent[1]["tool_calls"][0]["function"]["arguments"].as_str().unwrap()).unwrap();
        assert_eq!(first["command"], format!("cat > notes.txt <<'EOF'
[{} more characters of this earlier call are left out of the history]", body.chars().count() - 23));
        assert_eq!(first["timeout"], 30);
        let last: Value = serde_json::from_str(sent[3]["tool_calls"][0]["function"]["arguments"].as_str().unwrap()).unwrap();
        assert_eq!(last["command"], body, "the reply after the floor keeps its whole argument");
        assert_eq!(convert_messages_floor(&messages, true, Some(1), None), convert_messages_keeping(&messages, true, Some(1)), "no limit sends every argument whole");
        assert_eq!(long_argument_chars(&messages[1], 1500), body.chars().count(), "the long command counts toward the floor");
        assert_eq!(long_argument_chars(&messages[1], 5000), 0);
    }

    #[test]
    fn the_reasoning_floor_moves_only_in_batches_and_replays_the_same_way() {
        let replies: Vec<(u64, u64)> = vec![(500, 1000), (1500, 2000), (300, 4000), (100, 4500), (2500, 5000), (50, 9000)];
        assert_eq!(reasoning_floor(&replies[..2], 2000, 0.15, 2), 0, "nothing before the last two replies yet");
        assert_eq!(reasoning_floor(&replies[..3], 2000, 0.15, 2), 0, "500 tokens are below the threshold");
        assert_eq!(reasoning_floor(&replies[..4], 2000, 0.15, 2), 2, "2,000 tokens at 2,000 and above 15% of 4,000 move the floor");
        assert_eq!(reasoning_floor(&replies[..5], 2000, 0.15, 2), 2, "the floor stays until the rule fires again");
        assert_eq!(reasoning_floor(&replies, 2000, 0.15, 2), 2, "400 tokens since the floor do not move it");
        assert_eq!(reasoning_floor(&replies, 2000, 0.9, 2), 0, "a share the reasoning does not reach keeps every reply");
    }

    #[test]
    fn keeps_the_reasoning_field_name_the_server_used() {
        let mut assembler = StreamAssembler::default();
        assembler.push_line(r#"data: {"choices":[{"delta":{"reasoning":"hm"},"finish_reason":"stop"}]}"#);
        let raw = assembler.finish().unwrap();
        let mut assistant = Message::new(Role::Assistant, "ok");
        assistant.extra = json!({ "response": raw });
        let sent = convert_messages(&[assistant], true);
        assert_eq!(sent[0]["reasoning"], "hm");
        assert!(sent[0].get("reasoning_content").is_none());
    }

    #[test]
    fn sends_a_reply_limit_to_a_local_server_when_none_is_set() {
        let config = |url: &str, max: Option<u32>| ProviderConfig { kind: "openai".into(), base_url: url.into(), max_tokens: max, ..Default::default() };
        let body = OpenAiProvider::new(config("http://127.0.0.1:8080/v1", None), "m").request_body(&[], &[]);
        assert_eq!(body["max_tokens"], 16000);
        let body = OpenAiProvider::new(config("http://localhost:8080/v1", Some(4096)), "m").request_body(&[], &[]);
        assert_eq!(body["max_tokens"], 4096);
        let body = OpenAiProvider::new(config("https://api.openai.com/v1", None), "m").request_body(&[], &[]);
        assert!(body.get("max_tokens").is_none());
    }

    #[test]
    fn the_reply_limit_applies_to_ordinary_steps_only() {
        let config = |resend: Option<&str>| ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reply_limit: Some(4000), reply_limit_resend: resend.map(String::from), ..Default::default() };
        let mut provider = OpenAiProvider::new(config(None), "m");
        let body = provider.request_body(&[], &[]);
        assert_eq!(body["max_tokens"], 4000);
        assert!(body["chat_template_kwargs"].get("enable_thinking").is_none());
        provider.set_reply_kind(ReplyKind::ResendAfterCut);
        let body = provider.request_body(&[], &[]);
        assert_eq!(body["max_tokens"], 16000);
        assert_eq!(body["chat_template_kwargs"]["enable_thinking"], false);
        provider.set_reply_kind(ReplyKind::Summary);
        assert_eq!(provider.request_body(&[], &[])["max_tokens"], 16000);
        let mut thinking_on = OpenAiProvider::new(config(Some("thinking_on")), "m");
        thinking_on.set_reply_kind(ReplyKind::ResendAfterCut);
        assert!(thinking_on.request_body(&[], &[])["chat_template_kwargs"].get("enable_thinking").is_none());
        let off = ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reply_limit: Some(0), ..Default::default() };
        let mut plain = OpenAiProvider::new(off, "m");
        assert_eq!(plain.request_body(&[], &[])["max_tokens"], 16000, "0 turns the limit off");
        plain.set_reply_kind(ReplyKind::ResendAfterCut);
        let body = plain.request_body(&[], &[]);
        assert_eq!(body["max_tokens"], 16000);
        assert!(body["chat_template_kwargs"].get("enable_thinking").is_none(), "no reply limit, no change");
    }

    #[test]
    fn the_reasoning_budget_is_sent_on_agent_replies_only() {
        let config = |budget: Option<u32>, field: Option<&str>, thinking: Option<&str>| ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reasoning_budget: budget, reasoning_budget_field: field.map(String::from), thinking: thinking.map(String::from), ..Default::default() };
        let mut provider = OpenAiProvider::new(config(Some(8000), None, None), "m");
        assert_eq!(provider.request_body(&[], &[])["thinking_budget"], 8000);
        provider.set_reply_kind(ReplyKind::ResendAfterCut);
        assert_eq!(provider.request_body(&[], &[])["thinking_budget"], 8000, "a resend is an agent reply");
        provider.set_reply_kind(ReplyKind::AfterCheck);
        let after_check = provider.request_body(&[], &[]);
        assert_eq!(after_check["chat_template_kwargs"]["enable_thinking"], false, "the reply after the short turn check thinks not at all");
        assert!(after_check.get("thinking_budget").is_none(), "and gets no budget");
        provider.set_reply_kind(ReplyKind::Summary);
        assert!(provider.request_body(&[], &[]).get("thinking_budget").is_none(), "not on a compaction summary or a title");
        assert!(OpenAiProvider::new(config(None, None, None), "m").request_body(&[], &[]).get("thinking_budget").is_none(), "unset sends nothing");
        assert!(OpenAiProvider::new(config(Some(0), None, None), "m").request_body(&[], &[]).get("thinking_budget").is_none(), "0 sends nothing");
        let vllm = OpenAiProvider::new(config(Some(6000), Some("thinking_token_budget"), None), "m").request_body(&[], &[]);
        assert_eq!(vllm["thinking_token_budget"], 6000);
        assert!(vllm.get("thinking_budget").is_none());
        assert!(OpenAiProvider::new(config(Some(8000), None, Some("off")), "m").request_body(&[], &[]).get("thinking_budget").is_none(), "not with thinking off");
        let mut phased = OpenAiProvider::new(ProviderConfig { reasoning_budget_after_change: Some(4000), ..config(Some(8000), None, None) }, "m");
        assert_eq!(phased.request_body(&[], &[])["thinking_budget"], 8000, "before a file change");
        phased.set_files_changed(true);
        assert_eq!(phased.request_body(&[], &[])["thinking_budget"], 4000, "after a file change");
        phased.set_files_changed(false);
        assert_eq!(phased.request_body(&[], &[])["thinking_budget"], 8000, "a new turn starts again");
        let mut only_after = OpenAiProvider::new(ProviderConfig { reasoning_budget_after_change: Some(4000), ..config(None, None, None) }, "m");
        only_after.set_files_changed(true);
        assert!(only_after.request_body(&[], &[]).get("thinking_budget").is_none(), "the budget after a change needs reasoning_budget");
        let limited = ProviderConfig { reply_limit: Some(4000), ..config(Some(8000), None, None) };
        assert!(OpenAiProvider::new(limited, "m").request_body(&[], &[]).get("thinking_budget").is_none(), "not when the reply limit is below the budget");
    }

    #[test]
    fn a_reasoning_budget_at_or_above_max_tokens_is_refused_at_startup() {
        let config = |budget: u32, max: Option<u32>| ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reasoning_budget: Some(budget), max_tokens: max, ..Default::default() };
        let error = check_reasoning_budget("local", &config(20000, None)).unwrap_err().to_string();
        assert!(error.contains("20000") && error.contains("16000") && error.contains("providers.local.reasoning_budget"), "{error}");
        assert!(check_reasoning_budget("local", &config(8000, Some(8000))).is_err());
        assert!(check_reasoning_budget("local", &config(8000, None)).is_ok());
        let hosted = ProviderConfig { base_url: "https://api.example.com/v1".into(), ..config(20000, None) };
        assert!(check_reasoning_budget("hosted", &hosted).is_ok(), "no limit is known for a hosted server that was given none");
    }

    #[test]
    fn the_reply_limit_is_unset_by_default_and_off_when_thinking_is_off() {
        let config = |limit: Option<u32>, thinking: Option<&str>| ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reply_limit: limit, thinking: thinking.map(String::from), ..Default::default() };
        assert_eq!(OpenAiProvider::new(config(None, None), "m").request_body(&[], &[])["max_tokens"], 16000);
        assert_eq!(OpenAiProvider::new(config(Some(4000), None), "m").request_body(&[], &[])["max_tokens"], 4000);
        assert_eq!(OpenAiProvider::new(config(Some(4000), Some("off")), "m").request_body(&[], &[])["max_tokens"], 16000);
    }

    #[test]
    fn a_cut_reply_with_no_reasoning_drops_the_limit_for_the_session() {
        let mut provider = OpenAiProvider::new(ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), reply_limit: Some(4000), ..Default::default() }, "m");
        let cut = |reasoning: &str| ModelResponse { finish_reason: "length".into(), raw: json!({ "choices": [{ "message": { "content": "x", "reasoning_content": reasoning } }] }), ..Default::default() };
        assert!(has_reasoning(&cut("thinking")));
        assert!(!has_reasoning(&cut("")));
        provider.limited = true;
        provider.note_reply(&cut("thinking"));
        assert_eq!(provider.request_body(&[], &[])["max_tokens"], 4000, "a cut with reasoning keeps the limit");
        provider.note_reply(&cut(""));
        assert_eq!(provider.request_body(&[], &[])["max_tokens"], 16000);
    }

    #[test]
    fn asks_a_local_server_to_preserve_thinking() {
        let config = |url: &str, preserve: Option<bool>| ProviderConfig { kind: "openai".into(), base_url: url.into(), preserve_thinking: preserve, ..Default::default() };
        let body = OpenAiProvider::new(config("http://127.0.0.1:8080/v1", None), "m").request_body(&[], &[]);
        assert_eq!(body["chat_template_kwargs"]["preserve_thinking"], true);
        let body = OpenAiProvider::new(config("https://api.openai.com/v1", None), "m").request_body(&[], &[]);
        assert!(body.get("chat_template_kwargs").is_none());
        let body = OpenAiProvider::new(config("http://localhost:8080/v1", Some(false)), "m").request_body(&[], &[]);
        assert!(body.get("chat_template_kwargs").is_none());
    }

    #[test]
    fn the_thinking_setting_turns_thinking_on_off_or_on_for_the_first_request_of_a_turn() {
        let config = |thinking: &str| ProviderConfig { kind: "openai".into(), base_url: "http://127.0.0.1:8080/v1".into(), thinking: Some(thinking.into()), ..Default::default() };
        let user = vec![Message::user("go")];
        let after_tool = vec![Message::user("go"), Message::new(Role::Assistant, ""), Message::tool("1", "out")];
        let enable = |thinking: &str, messages: &[Message]| OpenAiProvider::new(config(thinking), "m").request_body(messages, &[])["chat_template_kwargs"]["enable_thinking"].clone();
        assert_eq!(enable("off", &user), json!(false));
        assert_eq!(enable("on", &after_tool), json!(true));
        assert_eq!(enable("first", &user), json!(true));
        assert_eq!(enable("first", &after_tool), json!(false));
        let body = OpenAiProvider::new(config("first"), "m").request_body(&user, &[]);
        assert_eq!(body["chat_template_kwargs"]["preserve_thinking"], true, "preserve_thinking is kept beside it");
    }

    #[test]
    fn round_trips_tool_calls() {
        let raw = json!({"choices": [{"message": {"content": null, "tool_calls": [{"id": "x", "type": "function", "function": {"name": "bash", "arguments": "{\"command\":\"ls\"}"}}]}, "finish_reason": "tool_calls"}], "usage": {"prompt_tokens": 7, "completion_tokens": 3}});
        let parsed = parse_response(&raw);
        assert_eq!(parsed.tool_calls[0].arguments["command"], "ls");
        let mut assistant = Message::new(Role::Assistant, "");
        assistant.tool_calls = parsed.tool_calls.clone();
        let sent = convert_messages(&[assistant], true);
        assert_eq!(sent[0]["tool_calls"][0]["function"]["arguments"], "{\"command\":\"ls\"}");
    }
}
