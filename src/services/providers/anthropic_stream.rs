//! Joins a streamed Messages API reply (`stream: true`) into the JSON document the API returns
//! without streaming, so `anthropic::parse_response` reads both the same way.

use std::time::{Duration, Instant};

use serde_json::{json, Map, Value};

use crate::models::model_response::ReplyDelta;

/// One content block being put together from stream events. Tool input arrives as pieces of
/// JSON text, which are parsed when the block ends.
struct PartialBlock {
    block: Value,
    input_json: String,
}

/// Collects the events of one streamed reply.
#[derive(Default)]
pub struct MessageStreamAssembler {
    message: Map<String, Value>,
    blocks: Vec<PartialBlock>,
    usage: Map<String, Value>,
    stop_reason: Value,
    stop_sequence: Value,
    error: Option<Value>,
    stopped: bool,
    saw_event: bool,
    plain: String,
    /// Tool input text that did not parse as a JSON object, kept for the trajectory.
    unparsed_inputs: Vec<String>,
    /// When the request was sent, how long after that the first delta of any kind arrived, and
    /// how long until the first delta with text, thinking, a signature or tool input. With the
    /// thinking token count beta the first delta is usually an empty count.
    pub started: Option<Instant>,
    pub first_event: Option<Duration>,
    pub first_token: Option<Duration>,
    /// The API's newest estimate of the thinking tokens so far (`estimated_tokens`).
    pub estimated_thinking: Option<u64>,
    /// The pieces read since `take_deltas` was last called.
    deltas: Vec<ReplyDelta>,
    /// The text block the last piece of text came from.
    text_block: Option<usize>,
}

impl MessageStreamAssembler {
    /// Builds an assembler that times the first content delta from `started`.
    /// @param started - when the request was sent
    pub fn new(started: Instant) -> Self {
        MessageStreamAssembler { started: Some(started), ..Default::default() }
    }

    /// Takes one line of the event stream. `event:` lines and blank lines carry nothing the
    /// `data:` payload does not. Other lines are kept in case the server sent plain JSON.
    /// @param line - one line, without its line ending
    pub fn push_line(&mut self, line: &str) {
        if line.starts_with("event:") || line.trim().is_empty() {
            return;
        }
        let Some(payload) = line.strip_prefix("data:") else {
            self.plain.push_str(line);
            self.plain.push('\n');
            return;
        };
        if let Ok(event) = serde_json::from_str::<Value>(payload.trim()) {
            self.saw_event = true;
            self.push_event(&event);
        }
    }

    /// Returns the pieces of text and thinking read since the last call.
    pub fn take_deltas(&mut self) -> Vec<ReplyDelta> {
        std::mem::take(&mut self.deltas)
    }

    /// Keeps one delta's text or thinking as a piece to pass on. A second text block starts with a
    /// line break, the way `parse_response` joins the blocks.
    /// @param index - the delta's block
    /// @param delta - the `delta` of a `content_block_delta` event
    fn keep_piece(&mut self, index: usize, delta: &Value) {
        let text = |key: &str| delta[key].as_str().filter(|text| !text.is_empty()).map(String::from);
        match delta["type"].as_str().unwrap_or("") {
            "text_delta" => {
                let Some(piece) = text("text") else { return };
                let new_block = self.text_block.replace(index).is_some_and(|last| last != index);
                self.deltas.push(ReplyDelta::Text(if new_block { format!("\n{piece}") } else { piece }));
            }
            "thinking_delta" => self.deltas.extend(text("thinking").map(ReplyDelta::Thinking)),
            _ => {}
        }
    }

    /// Applies one parsed stream event.
    /// @param event - the `data:` payload
    fn push_event(&mut self, event: &Value) {
        match event["type"].as_str().unwrap_or("") {
            "message_start" => self.start_message(&event["message"]),
            "content_block_start" => self.start_block(event),
            "content_block_delta" => self.push_delta(event),
            "content_block_stop" => self.stop_block(event),
            "message_delta" => self.push_message_delta(event),
            "message_stop" => self.stopped = true,
            "error" => self.error = Some(event["error"].clone()),
            _ => {}
        }
    }

    /// Keeps the message's id, model and role, and its input usage.
    /// @param message - the `message` of a `message_start` event
    fn start_message(&mut self, message: &Value) {
        if let Some(map) = message.as_object() {
            for (key, value) in map {
                if key != "content" && key != "usage" {
                    self.message.insert(key.clone(), value.clone());
                }
            }
        }
        merge_usage(&mut self.usage, &message["usage"]);
    }

    /// Opens a block at its index. A tool call's input starts empty and is filled by deltas.
    /// @param event - a `content_block_start` event
    fn start_block(&mut self, event: &Value) {
        let index = event["index"].as_u64().unwrap_or(self.blocks.len() as u64) as usize;
        while self.blocks.len() <= index {
            self.blocks.push(PartialBlock { block: Value::Null, input_json: String::new() });
        }
        self.blocks[index] = PartialBlock { block: event["content_block"].clone(), input_json: String::new() };
    }

    /// Appends one delta to its block and records the time of the first one.
    /// @param event - a `content_block_delta` event
    fn push_delta(&mut self, event: &Value) {
        let delta = &event["delta"];
        self.note_times(delta);
        if let Some(estimate) = delta["estimated_tokens"].as_u64() {
            self.estimated_thinking = Some(estimate);
        }
        let index = event["index"].as_u64().unwrap_or(0) as usize;
        if index >= self.blocks.len() {
            return;
        }
        self.keep_piece(index, delta);
        let slot = &mut self.blocks[index];
        match delta["type"].as_str().unwrap_or("") {
            "text_delta" => append_text(&mut slot.block, "text", delta["text"].as_str()),
            "thinking_delta" => append_text(&mut slot.block, "thinking", delta["thinking"].as_str()),
            "signature_delta" => append_text(&mut slot.block, "signature", delta["signature"].as_str()),
            "input_json_delta" => slot.input_json.push_str(delta["partial_json"].as_str().unwrap_or("")),
            _ => {}
        }
    }

    /// Records the time of the first delta, and of the first delta that carries content.
    /// @param delta - the `delta` of a `content_block_delta` event
    fn note_times(&mut self, delta: &Value) {
        let now = self.started.map(|started| started.elapsed());
        if self.first_event.is_none() {
            self.first_event = now;
        }
        let content = ["text", "thinking", "signature", "partial_json"].iter().any(|key| delta[*key].as_str().is_some_and(|t| !t.is_empty()));
        if self.first_token.is_none() && content {
            self.first_token = now;
        }
    }

    /// Closes a block: a tool call's collected JSON text becomes its input object.
    /// @param event - a `content_block_stop` event
    fn stop_block(&mut self, event: &Value) {
        let index = event["index"].as_u64().unwrap_or(0) as usize;
        let unparsed = self.blocks.get_mut(index).and_then(finish_input);
        self.unparsed_inputs.extend(unparsed);
    }

    /// Keeps the stop reason and the output usage.
    /// @param event - a `message_delta` event
    fn push_message_delta(&mut self, event: &Value) {
        if !event["delta"]["stop_reason"].is_null() {
            self.stop_reason = event["delta"]["stop_reason"].clone();
        }
        if !event["delta"]["stop_sequence"].is_null() {
            self.stop_sequence = event["delta"]["stop_sequence"].clone();
        }
        merge_usage(&mut self.usage, &event["usage"]);
    }

    /// Returns the reply as the JSON the API sends without streaming. An `error` event, or a
    /// stream that ended before `message_stop`, is an error: a partial reply is never used.
    pub fn finish(mut self) -> Result<Value, StreamFailure> {
        if !self.saw_event {
            return serde_json::from_str(&self.plain).map_err(|e| StreamFailure::Broken(format!("neither an event stream nor JSON: {e}")));
        }
        if let Some(error) = self.error.take() {
            return Err(StreamFailure::Error(error));
        }
        if !self.stopped {
            return Err(StreamFailure::Broken("the stream ended before message_stop".into()));
        }
        for slot in &mut self.blocks {
            if let Some(text) = finish_input(slot) {
                self.unparsed_inputs.push(text);
            }
        }
        let content: Vec<Value> = self.blocks.into_iter().map(|slot| slot.block).filter(|block| !block.is_null()).collect();
        let mut message = self.message;
        message.insert("content".into(), Value::Array(content));
        message.insert("stop_reason".into(), self.stop_reason);
        message.insert("stop_sequence".into(), self.stop_sequence);
        message.insert("usage".into(), Value::Object(self.usage));
        message.insert("streamed".into(), json!(true));
        if !self.unparsed_inputs.is_empty() {
            message.insert("unparsed_tool_inputs".into(), json!(self.unparsed_inputs));
        }
        Ok(Value::Object(message))
    }
}

/// Why a stream gave no usable reply.
#[derive(Debug, Clone, PartialEq)]
pub enum StreamFailure {
    /// The server sent an `error` event, such as `overloaded_error`.
    Error(Value),
    /// The stream was cut off, or was neither events nor JSON.
    Broken(String),
}

/// Appends streamed text to a string field of a block.
/// @param block - the content block
/// @param key - the field, such as `text` or `thinking`
/// @param text - the piece to append
fn append_text(block: &mut Value, key: &str, text: Option<&str>) {
    let Some(text) = text else { return };
    let current = block[key].as_str().unwrap_or("").to_string();
    block[key] = Value::String(current + text);
}

/// Turns a tool call's collected JSON text into its `input`. Empty text is an empty object, and
/// text that does not parse (a reply cut at `max_tokens`) is also an empty object, which is what
/// the API returns for a cut call without streaming. Returns the text when it did not parse.
/// @param slot - the block being closed
fn finish_input(slot: &mut PartialBlock) -> Option<String> {
    if slot.block["type"] != "tool_use" && slot.block["type"] != "server_tool_use" {
        return None;
    }
    let text = std::mem::take(&mut slot.input_json);
    if text.trim().is_empty() {
        if !slot.block["input"].is_object() {
            slot.block["input"] = json!({});
        }
        return None;
    }
    match serde_json::from_str::<Value>(&text).ok().filter(Value::is_object) {
        Some(input) => {
            slot.block["input"] = input;
            None
        }
        None => {
            slot.block["input"] = json!({});
            Some(text)
        }
    }
}

/// Copies the usage fields of an event over the ones already seen, skipping nulls.
/// @param usage - the usage collected so far
/// @param update - the event's usage object
fn merge_usage(usage: &mut Map<String, Value>, update: &Value) {
    if let Some(map) = update.as_object() {
        for (key, value) in map {
            if !value.is_null() {
                usage.insert(key.clone(), value.clone());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Feeds lines to a new assembler and returns its result.
    /// @param lines - the stream lines
    fn assemble(lines: &[&str]) -> Result<Value, StreamFailure> {
        let mut assembler = MessageStreamAssembler::new(Instant::now());
        for line in lines {
            assembler.push_line(line);
        }
        assembler.finish()
    }

    #[test]
    fn joins_thinking_text_and_a_split_tool_call() {
        let lines = [
            "event: message_start",
            r#"data: {"type":"message_start","message":{"id":"m1","type":"message","role":"assistant","model":"claude-haiku-5-5","content":[],"stop_reason":null,"usage":{"input_tokens":10,"cache_read_input_tokens":5,"output_tokens":1}}}"#,
            r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm"}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG"}}"#,
            r#"data: {"type":"content_block_stop","index":0}"#,
            r#"data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}"#,
            r#"data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Listing."}}"#,
            r#"data: {"type":"content_block_stop","index":1}"#,
            r#"data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"t1","name":"bash","input":{}}}"#,
            r#"data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\"comm"}}"#,
            r#"data: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"and\":\"ls\"}"}}"#,
            r#"data: {"type":"content_block_stop","index":2}"#,
            r#"data: {"type":"message_delta","delta":{"stop_reason":"tool_use","stop_sequence":null},"usage":{"output_tokens":42}}"#,
            r#"data: {"type":"message_stop"}"#,
        ];
        let raw = assemble(&lines).unwrap();
        assert_eq!(raw["content"][0], json!({"type":"thinking","thinking":"hm","signature":"SIG"}));
        assert_eq!(raw["content"][1]["text"], "Listing.");
        assert_eq!(raw["content"][2]["input"], json!({"command":"ls"}));
        assert_eq!(raw["stop_reason"], "tool_use");
        assert_eq!(raw["usage"]["input_tokens"], 10);
        assert_eq!(raw["usage"]["output_tokens"], 42);
        assert_eq!(raw["usage"]["cache_read_input_tokens"], 5);
    }

    #[test]
    fn thinking_token_counts_add_nothing_to_the_block() {
        let lines = [
            r#"data: {"type":"message_start","message":{"id":"m1","role":"assistant","usage":{"input_tokens":1}}}"#,
            r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"","estimated_tokens":50}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"","estimated_tokens":200}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"SIG"}}"#,
            r#"data: {"type":"content_block_stop","index":0}"#,
            r#"data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":9}}"#,
            r#"data: {"type":"message_stop"}"#,
        ];
        let mut assembler = MessageStreamAssembler::new(Instant::now());
        for line in &lines[..3] {
            assembler.push_line(line);
        }
        assert!(assembler.first_event.is_some());
        assert!(assembler.first_token.is_none(), "an empty count is not content");
        for line in &lines[3..] {
            assembler.push_line(line);
        }
        assert_eq!(assembler.estimated_thinking, Some(200));
        assert!(assembler.first_token.is_some());
        let raw = assembler.finish().unwrap();
        assert_eq!(raw["content"][0], json!({"type":"thinking","thinking":"","signature":"SIG"}));
    }

    #[test]
    fn text_and_thinking_are_passed_on_and_join_to_the_reply_text() {
        let mut assembler = MessageStreamAssembler::new(Instant::now());
        for line in [
            r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"","estimated_tokens":50}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm"}}"#,
            r#"data: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}"#,
            r#"data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"One"}}"#,
            r#"data: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":" two."}}"#,
        ] {
            assembler.push_line(line);
        }
        assert_eq!(assembler.take_deltas(), vec![ReplyDelta::Thinking("hm".into()), ReplyDelta::Text("One".into()), ReplyDelta::Text(" two.".into())]);
        assembler.push_line(r#"data: {"type":"content_block_start","index":2,"content_block":{"type":"text","text":""}}"#);
        assembler.push_line(r#"data: {"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"Three."}}"#);
        assert_eq!(assembler.take_deltas(), vec![ReplyDelta::Text("\nThree.".into())]);
    }

    #[test]
    fn a_cut_tool_call_has_an_empty_input() {
        let lines = [
            r#"data: {"type":"message_start","message":{"id":"m1","role":"assistant","usage":{"input_tokens":1}}}"#,
            r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"bash","input":{}}}"#,
            r#"data: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"command\":\"echo"}}"#,
            r#"data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":9}}"#,
            r#"data: {"type":"message_stop"}"#,
        ];
        let raw = assemble(&lines).unwrap();
        assert_eq!(raw["content"][0]["input"], json!({}));
        assert_eq!(raw["stop_reason"], "max_tokens");
        assert_eq!(raw["unparsed_tool_inputs"][0], "{\"command\":\"echo");
    }

    #[test]
    fn an_error_event_or_a_missing_stop_is_a_failure() {
        let error = [r#"data: {"type":"message_start","message":{"id":"m"}}"#, r#"data: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#];
        assert!(matches!(assemble(&error), Err(StreamFailure::Error(_))));
        let cut = [r#"data: {"type":"message_start","message":{"id":"m"}}"#, r#"data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}"#];
        assert!(matches!(assemble(&cut), Err(StreamFailure::Broken(_))));
    }

    #[test]
    fn plain_json_is_accepted() {
        let raw = assemble(&[r#"{"content":[{"type":"text","text":"hi"}],"stop_reason":"end_turn"}"#]).unwrap();
        assert_eq!(raw["content"][0]["text"], "hi");
    }
}
