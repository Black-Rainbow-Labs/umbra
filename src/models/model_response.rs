//! What a provider returns for one model call, already converted out of its wire format.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::message::ToolCall;

/// Token counts reported by the provider for one call.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cache_read_tokens: u64,
    pub cache_write_tokens: u64,
    /// The part of `output_tokens` the model spent reasoning, when the server reports it.
    #[serde(default)]
    pub reasoning_tokens: u64,
}

/// A piece of a reply, sent on while the model is still writing it.
#[derive(Debug, Clone, PartialEq)]
pub enum ReplyDelta {
    /// Text of the reply.
    Text(String),
    /// Text of the model's thinking.
    Thinking(String),
    /// A tool call whose arguments are complete, while the model may go on writing the next one.
    ToolCall(ToolCall),
    /// The request failed after pieces were sent and is being sent again: the pieces so far belong
    /// to a reply that will not be used, and the next ones start a new reply.
    Restarted,
}

/// One model reply.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ModelResponse {
    pub content: String,
    pub tool_calls: Vec<ToolCall>,
    pub finish_reason: String,
    pub usage: Usage,
    pub cost: f64,
    /// The provider's raw JSON response, kept for the trajectory file.
    pub raw: Value,
    /// How long the call took: `total_ms`, `first_token_ms` (streamed replies only: the first
    /// content, reasoning or tool call text) and the server's own `timings` when it sends them.
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub timing: Value,
}
