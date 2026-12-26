//! A scripted provider that returns replies from a JSON file in order. It makes runs repeatable
//! without a network, which is how Umbra's own tests drive the agent loop.
//!
//! The file is a JSON array. Each entry is either a string (the reply text) or an object
//! `{"content": "...", "tool_calls": [{"name": "bash", "arguments": {"command": "ls"}}]}`, or
//! `{"error": {"status": 400, "body": "prompt is too long"}}` to make that call fail the way a
//! server would. An object may also have `"sleep_ms"`: the call waits that long first, the way a
//! slow model does, and Ctrl+C ends the wait. `"finish_reason"` sets the reason the reply ended,
//! such as `length` for a reply cut at the reply limit.
//!
//! When `UMBRA_REPLAY_RECORD` names a file, every request is appended to it as one JSON line
//! holding the messages and tool names, so a test can read exactly what the model was sent. A line
//! sent by a sub agent has an `agent` field with the sub agent's number.
//!
//! A sub agent's provider reads the same script as the session's, from the same position, so one
//! script lists the replies of the session and of its sub agents in the order they are asked for.
//! An entry may carry `"usage"` (`input_tokens`, `output_tokens`, `cache_read_tokens`) and
//! `"cost"`, so a test can check how a sub agent's numbers are added up.

use std::cell::Cell;
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use anyhow::{bail, Context, Result};
use serde_json::{json, Value};

use super::{Provider, ProviderError, ToolSpec};
use crate::models::config::ProviderConfig;
use crate::models::message::{Message, ToolCall};
use crate::models::model_response::{ModelResponse, ReplyDelta};
use crate::utils::interrupt;

thread_local! {
    /// Set while a sub agent's provider is built on this thread; holds the sub agent's number.
    static CHILD: Cell<Option<u32>> = const { Cell::new(None) };
}

/// The position in each script file of the first provider that read it.
fn cursors() -> &'static Mutex<HashMap<String, Arc<AtomicUsize>>> {
    static CURSORS: OnceLock<Mutex<HashMap<String, Arc<AtomicUsize>>>> = OnceLock::new();
    CURSORS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Builds a provider with `build` as the provider of sub agent `number`: a replay provider made
/// inside shares the session's position in its script and marks its recorded requests.
/// @param number - the sub agent's number
/// @param build - the code that creates the provider
pub fn as_child<T>(number: u32, build: impl FnOnce() -> T) -> T {
    CHILD.with(|cell| cell.set(Some(number)));
    let built = build();
    CHILD.with(|cell| cell.set(None));
    built
}

/// Replays scripted replies.
pub struct ReplayProvider {
    replies: Vec<Value>,
    next: Arc<AtomicUsize>,
    /// The sub agent this provider serves, None for the session's own.
    child: Option<u32>,
    model: String,
    file: String,
    /// The `reply_limit` setting, so a script can test a reply cut at it.
    reply_limit: Option<u32>,
    kind: super::ReplyKind,
    limited: bool,
}

impl ReplayProvider {
    /// Loads the script. The file comes from `replay_file` in the config, or from the model name
    /// itself, so `-m replay/path/to/script.json` works with no config.
    /// @param config - the provider settings
    /// @param model - the model name, used as the file path when `replay_file` is empty
    pub fn new(config: &ProviderConfig, model: &str) -> Result<Self> {
        let file = if config.replay_file.is_empty() { model.to_string() } else { config.replay_file.clone() };
        let text = std::fs::read_to_string(&file).with_context(|| format!("reading replay file {file}"))?;
        let replies: Value = serde_json::from_str(&text).with_context(|| format!("parsing replay file {file}"))?;
        let Value::Array(replies) = replies else { bail!("replay file {file} must hold a JSON array") };
        let child = CHILD.with(Cell::get);
        let mut known = cursors().lock().unwrap_or_else(|e| e.into_inner());
        // The first provider of a file keeps its position in the table for sub agents; any other
        // provider that is not a sub agent's, such as the one for the session title, starts at 0.
        let next = match (child, known.get(&file)) {
            (Some(_), Some(shared)) => shared.clone(),
            (_, Some(_)) => Arc::new(AtomicUsize::new(0)),
            (_, None) => known.entry(file.clone()).or_insert_with(|| Arc::new(AtomicUsize::new(0))).clone(),
        };
        Ok(ReplayProvider { replies, next, child, model: model.to_string(), file, reply_limit: config.reply_limit, kind: super::ReplyKind::Normal, limited: false })
    }
}

impl Provider for ReplayProvider {
    /// Returns the next scripted reply, or an error when the script has run out. A scripted reply
    /// comes whole, so no pieces are sent.
    /// @param messages - recorded, and read to tell a title request apart
    /// @param tools - recorded
    /// @param _on_delta - never called
    fn complete_streaming(&mut self, messages: &[Message], tools: &[ToolSpec], _on_delta: &mut dyn FnMut(ReplyDelta)) -> Result<ModelResponse, ProviderError> {
        if is_title_request(messages) {
            return self.title_reply();
        }
        record_request(messages, tools, self.child);
        self.limited = self.kind == super::ReplyKind::Normal && self.reply_limit.is_some();
        while self.replies.get(self.next.load(Ordering::SeqCst)).is_some_and(|e| e.get("title_reply").is_some()) {
            self.next.fetch_add(1, Ordering::SeqCst);
        }
        let position = self.next.load(Ordering::SeqCst);
        let Some(entry) = self.replies.get(position).cloned() else {
            return Err(ProviderError::fatal(format!("replay file {} has no reply number {}", self.file, position + 1)));
        };
        self.next.fetch_add(1, Ordering::SeqCst);
        let sleep_ms = entry.get("sleep_ms").and_then(Value::as_u64).unwrap_or(0);
        if sleep_ms > 0 && !interrupt::sleep(Duration::from_millis(sleep_ms)) {
            return Err(ProviderError::interrupted());
        }
        if let Some(error) = entry.get("error") {
            let status = error["status"].as_u64().unwrap_or(500) as u16;
            return Err(ProviderError::from_status(status, error["body"].as_str().unwrap_or("")));
        }
        Ok(scripted_response(&entry, position + 1))
    }

    /// The model name.
    fn model_name(&self) -> &str {
        &self.model
    }

    /// Remembers what the next requests are, as the OpenAI provider does.
    /// @param kind - the reply kind
    fn set_reply_kind(&mut self, kind: super::ReplyKind) {
        self.kind = kind;
    }

    /// True when `reply_limit` is set and the last request was an ordinary step.
    fn reply_limited(&self) -> bool {
        self.limited
    }

    /// The settings recorded in the trajectory.
    fn describe(&self) -> Value {
        json!({ "provider": "replay", "model_name": self.model, "replay_file": self.file })
    }
}

/// True for the request that asks for a session's title, which a script answers with an entry
/// of the form `{"title_reply": "..."}` wherever it is in the file, and which is not recorded.
/// @param messages - the request's messages
fn is_title_request(messages: &[Message]) -> bool {
    messages.first().is_some_and(|m| m.content.starts_with("You name coding sessions"))
}

impl ReplayProvider {
    /// Answers a title request with the script's `title_reply` entry, or fails when it has none.
    fn title_reply(&self) -> Result<ModelResponse, ProviderError> {
        let found = self.replies.iter().find_map(|e| e.get("title_reply").and_then(Value::as_str).map(String::from));
        match found {
            Some(text) => Ok(ModelResponse { content: text, finish_reason: "stop".into(), ..Default::default() }),
            None => Err(ProviderError::fatal("the replay file has no title_reply")),
        }
    }
}

/// Appends one request to the file named by `UMBRA_REPLAY_RECORD`, when it is set. A failure to
/// write is printed and otherwise ignored, since recording only serves tests.
/// @param messages - the messages the agent sent
/// @param tools - the tools it offered
/// @param child - the sub agent that sent it, if one did
fn record_request(messages: &[Message], tools: &[ToolSpec], child: Option<u32>) {
    let Ok(path) = std::env::var("UMBRA_REPLAY_RECORD") else { return };
    let sent: Vec<Value> = messages.iter().map(|m| json!({ "role": m.role, "content": m.content, "tool_call_id": m.tool_call_id, "tool_calls": m.tool_calls, "images": m.images.iter().map(|i| json!({ "media_type": i.media_type, "width": i.width, "height": i.height, "bytes": i.data.len() * 3 / 4, "source": i.source })).collect::<Vec<_>>() })).collect();
    let mut line = json!({ "messages": sent, "tools": tools.iter().map(|t| t.name.clone()).collect::<Vec<_>>() });
    if let Some(number) = child {
        line["agent"] = json!(number);
    }
    let line = line.to_string();
    let written = std::fs::OpenOptions::new().create(true).append(true).open(&path).and_then(|mut file| std::io::Write::write_all(&mut file, format!("{line}
").as_bytes()));
    if let Err(error) = written {
        eprintln!("umbra: could not record the replay request to {path}: {error}");
    }
}

/// Converts one script entry into a response.
/// @param entry - a string or an object with content and tool_calls
/// @param number - the reply number, used to build tool call ids
fn scripted_response(entry: &Value, number: usize) -> ModelResponse {
    if let Value::String(text) = entry {
        return ModelResponse { content: text.clone(), finish_reason: "stop".into(), raw: entry.clone(), ..Default::default() };
    }
    let calls = entry["tool_calls"].as_array().cloned().unwrap_or_default();
    let tool_calls: Vec<ToolCall> = calls
        .iter()
        .enumerate()
        .map(|(i, c)| ToolCall { id: format!("replay_{number}_{i}"), name: c["name"].as_str().unwrap_or("bash").to_string(), arguments: c["arguments"].clone() })
        .collect();
    let default_reason = if tool_calls.is_empty() { "stop" } else { "tool_calls" };
    let finish_reason = entry["finish_reason"].as_str().unwrap_or(default_reason);
    let usage = &entry["usage"];
    let usage = crate::models::model_response::Usage { input_tokens: usage["input_tokens"].as_u64().unwrap_or(0), output_tokens: usage["output_tokens"].as_u64().unwrap_or(0), cache_read_tokens: usage["cache_read_tokens"].as_u64().unwrap_or(0), ..Default::default() };
    ModelResponse { content: entry["content"].as_str().unwrap_or("").to_string(), tool_calls, finish_reason: finish_reason.into(), usage, cost: entry["cost"].as_f64().unwrap_or(0.0), raw: entry.clone(), ..Default::default() }
}
