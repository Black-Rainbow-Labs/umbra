//! Model providers. Each one turns Umbra's message list into a request for one API and turns the
//! reply back into a `ModelResponse`.

pub mod anthropic;
pub mod anthropic_stream;
pub mod credentials;
pub mod effort;
pub mod openai;
pub mod pricing;
pub mod replay;

use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use serde_json::Value;

use crate::models::config::{ProviderConfig, UmbraConfig};
use crate::models::message::Message;
use crate::models::model_response::{ModelResponse, ReplyDelta};
use crate::utils::http::RequestError;
use crate::utils::interrupt;

/// A tool offered to the model in tool mode.
#[derive(Debug, Clone)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub input_schema: Value,
}

/// Why a model call failed, and whether trying again could help.
#[derive(Debug, Clone)]
pub struct ProviderError {
    pub message: String,
    pub retryable: bool,
    /// True when the server refused the request because it is longer than the context window.
    pub context_overflow: bool,
    /// True when the person pressed Ctrl+C while Umbra waited for the reply.
    pub interrupted: bool,
}

/// Phrases servers use when a request is longer than the model's context window: Anthropic,
/// OpenAI, llama.cpp, vLLM and OpenRouter.
const OVERFLOW_PHRASES: &[&str] = &["prompt is too long", "context length", "context_length_exceeded", "maximum context", "exceeds the available context size", "too many tokens", "context window"];

impl ProviderError {
    /// Builds an error from an HTTP status and body. 408, 409, 429 and 5xx are retryable;
    /// authentication, permission, not found and bad request errors are not.
    /// @param status - the HTTP status code
    /// @param body - the response body
    pub fn from_status(status: u16, body: &str) -> Self {
        let retryable = matches!(status, 408 | 409 | 429 | 500..=599);
        let context_overflow = matches!(status, 400 | 413) && is_overflow_text(body);
        ProviderError { message: format!("HTTP {status}: {}", body.chars().take(2000).collect::<String>()), retryable: retryable && !context_overflow, context_overflow, interrupted: false }
    }

    /// Builds a retryable error for a request that never reached the server.
    /// @param message - the network error
    pub fn network(message: impl Into<String>) -> Self {
        ProviderError { message: message.into(), retryable: true, context_overflow: false, interrupted: false }
    }

    /// Builds an error that retrying will not fix.
    /// @param message - the error text
    pub fn fatal(message: impl Into<String>) -> Self {
        ProviderError { message: message.into(), retryable: false, context_overflow: false, interrupted: false }
    }

    /// Builds the error for a call the person interrupted with Ctrl+C.
    pub fn interrupted() -> Self {
        ProviderError { message: "interrupted by the user".into(), retryable: false, context_overflow: false, interrupted: true }
    }

    /// Names the host that answered in an HTTP error, so `HTTP 401: ...` reads
    /// `HTTP 401 from gateway.example.com: ...`. Any other error is returned unchanged.
    /// @param url - the address the request was sent to
    pub fn naming_host(mut self, url: &str) -> Self {
        let host = credentials::host_of(url);
        if let Some((status, rest)) = self.message.split_once(": ").filter(|(head, _)| head.starts_with("HTTP ") && !head.contains(" from ")) {
            self.message = format!("{status} from {host}: {rest}");
        }
        self
    }

    /// Builds the error for a request that failed before a reply, or was interrupted.
    /// @param error - the HTTP helper's error
    pub fn from_request(error: RequestError) -> Self {
        match error {
            RequestError::Interrupted => ProviderError::interrupted(),
            RequestError::Failed(message) => ProviderError::network(message),
        }
    }
}

/// Returns true when an error body says the request was longer than the context window.
/// @param body - the error text from the server
pub fn is_overflow_text(body: &str) -> bool {
    let lower = body.to_lowercase();
    OVERFLOW_PHRASES.iter().any(|phrase| lower.contains(phrase))
}

/// What the next request is, for a provider with a reply limit (task-2712, E29).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ReplyKind {
    /// An ordinary step: the reply limit applies.
    #[default]
    Normal,
    /// The step after a reply was cut at the reply limit: the normal limit, and with
    /// `reply_limit_resend = "thinking_off"` no thinking.
    ResendAfterCut,
    /// A compaction summary, which needs room for a long reply: the normal limit.
    Summary,
    /// The reply right after the requirement check message with `requirement_check_thinking =
    /// false` (task-2766, E42b): sent with thinking off, so the check costs no reasoning tokens.
    AfterCheck,
}

/// Passes the pieces of a reply on to a front end, and says when a request that already sent some
/// is being sent again.
pub struct DeltaSink<'a> {
    on_delta: &'a mut dyn FnMut(ReplyDelta),
    /// True once the current attempt has sent a piece.
    sent: bool,
}

impl<'a> DeltaSink<'a> {
    /// Builds the sink of one model call.
    /// @param on_delta - receives each piece
    pub fn new(on_delta: &'a mut dyn FnMut(ReplyDelta)) -> Self {
        DeltaSink { on_delta, sent: false }
    }

    /// Called before each attempt of the call. After an attempt that sent pieces, it sends
    /// `ReplyDelta::Restarted`.
    pub fn start_attempt(&mut self) {
        if std::mem::take(&mut self.sent) {
            (self.on_delta)(ReplyDelta::Restarted);
        }
    }

    /// Passes pieces on, in order.
    /// @param deltas - the pieces one line of the stream held
    pub fn send(&mut self, deltas: Vec<ReplyDelta>) {
        for delta in deltas {
            self.sent = true;
            (self.on_delta)(delta);
        }
    }
}

/// One model behind one API.
pub trait Provider: Send {
    /// Sends the conversation and returns the model's reply.
    /// @param messages - the whole history; `Exit` messages are never sent
    /// @param tools - the tools offered in tool mode, empty in text mode
    fn complete(&mut self, messages: &[Message], tools: &[ToolSpec]) -> Result<ModelResponse, ProviderError> {
        self.complete_streaming(messages, tools, &mut |_| {})
    }

    /// Sends the conversation and returns the model's whole reply, passing its text and thinking
    /// on piece by piece while it arrives. A provider that does not stream sends no pieces.
    /// @param messages - the whole history; `Exit` messages are never sent
    /// @param tools - the tools offered in tool mode, empty in text mode
    /// @param on_delta - receives each piece, on the calling thread
    fn complete_streaming(&mut self, messages: &[Message], tools: &[ToolSpec], on_delta: &mut dyn FnMut(ReplyDelta)) -> Result<ModelResponse, ProviderError>;

    /// The model id sent to the API.
    fn model_name(&self) -> &str;

    /// The settings recorded in the trajectory, without secrets.
    fn describe(&self) -> Value;

    /// The model's context window in tokens, when the provider can find it out.
    fn context_window(&mut self) -> Option<u64> {
        None
    }

    /// Says what the next requests are, until it is called again. Only a provider with a
    /// `reply_limit` acts on it.
    /// @param kind - normal, a resend after a cut reply, or a compaction summary
    fn set_reply_kind(&mut self, kind: ReplyKind) {
        let _ = kind;
    }

    /// Says whether the current turn has changed a file, until it is called again. Only a
    /// provider with `reasoning_budget_after_change` acts on it.
    /// @param changed - true once a file has changed in this turn
    fn set_files_changed(&mut self, changed: bool) {
        let _ = changed;
    }

    /// True when the last request was sent with the reply limit, so a reply that ended at
    /// `finish_reason: length` was cut by that limit.
    fn reply_limited(&self) -> bool {
        false
    }
}

/// Builds the provider for a `provider/model` string such as `anthropic/claude-haiku-5-5`.
/// @param config - the merged config, which holds the provider table
/// @param model_spec - the model string from the command line or config
pub fn create_provider(config: &UmbraConfig, model_spec: &str) -> Result<Box<dyn Provider>> {
    let resolved = resolve_model(config, model_spec);
    let (provider_name, model) = split_model_spec(&resolved)?;
    let provider_config = config.providers.get(provider_name).ok_or_else(|| anyhow!("unknown provider '{provider_name}'. Known providers: {}", config.providers.keys().cloned().collect::<Vec<_>>().join(", ")))?;
    let provider_config = &effort::with_effort(provider_config, model, &config.effort);
    match provider_config.kind.as_str() {
        "anthropic" => Ok(Box::new(anthropic::AnthropicProvider::new(provider_config.clone(), model)?)),
        "openai" => {
            openai::check_reasoning_budget(provider_name, provider_config)?;
            Ok(Box::new(openai::OpenAiProvider::new(provider_config.clone(), model)))
        }
        "replay" => Ok(Box::new(replay::ReplayProvider::new(provider_config, model)?)),
        other => bail!("provider '{provider_name}' has unknown kind '{other}'. Use anthropic, openai or replay"),
    }
}

/// Checks that a model is set and that its provider has what it needs to sign in, without making
/// a request. Returns the reason it cannot be used, which says what to set.
/// @param config - the merged config, which holds the provider table
/// @param model_spec - the `provider/model` string
pub fn check_credentials(config: &UmbraConfig, model_spec: &str) -> Result<()> {
    let resolved = resolve_model(config, model_spec);
    let (provider_name, _) = split_model_spec(&resolved)?;
    let Some(provider) = config.providers.get(provider_name) else {
        bail!("unknown provider '{provider_name}'. Known providers: {}", config.providers.keys().cloned().collect::<Vec<_>>().join(", "));
    };
    match provider.kind.as_str() {
        "anthropic" => credentials::anthropic_credential(provider).map(|_| ()),
        "openai" if needs_api_key(provider) && credentials::api_key(provider).is_none() => bail!("no API key for provider '{provider_name}': set {} or api_key in ~/.umbra/config.toml", provider.api_key_env),
        _ => Ok(()),
    }
}

/// Turns a model name from `[models.<name>]` into its `provider/model` string. Any other value,
/// `provider/model` or a bare `claude...` name, is returned unchanged.
/// @param config - the merged config, which holds the named models
/// @param model_spec - a model name or a `provider/model` string
pub fn resolve_model(config: &UmbraConfig, model_spec: &str) -> String {
    match config.models.named.get(model_spec) {
        Some(named) if !model_spec.contains('/') && named.problem().is_none() => named.spec(),
        _ => model_spec.to_string(),
    }
}

/// The models a picker offers: the named models that can be used, the listed models, then each
/// known model on every provider that points at that model maker's own API and has a credential,
/// such as `claude-desktop/claude-haiku-5-5`. No request is made.
/// @param config - the merged config
pub fn offered_models(config: &UmbraConfig) -> Vec<String> {
    let mut offered = config.models.specs();
    for (name, provider) in &config.providers {
        if !serves_known_models(provider) || check_credentials(config, &format!("{name}/x")).is_err() {
            continue;
        }
        for known in crate::models::model_catalog::known_for_kind(&provider.kind) {
            let spec = format!("{name}/{}", known.model);
            if !offered.contains(&spec) {
                offered.push(spec);
            }
        }
    }
    offered
}

/// Returns true for a provider whose `base_url` is the official API of its kind, so the known
/// models of that kind are served there.
/// @param provider - the provider settings
fn serves_known_models(provider: &ProviderConfig) -> bool {
    match provider.kind.as_str() {
        "anthropic" => credentials::is_anthropic_api(&provider.base_url),
        "openai" => credentials::host_of(&provider.base_url).eq_ignore_ascii_case("api.openai.com"),
        _ => false,
    }
}

/// Returns true for an OpenAI compatible server that is not on this machine, which needs a key.
/// @param provider - the provider settings
fn needs_api_key(provider: &ProviderConfig) -> bool {
    let url = provider.base_url.to_lowercase();
    !(url.contains("://localhost") || url.contains("://127.0.0.1") || url.contains("://[::1]"))
}

/// Splits `provider/model`. A bare name that starts with `claude` means the anthropic provider.
/// @param model_spec - the model string
pub fn split_model_spec(model_spec: &str) -> Result<(&str, &str)> {
    if model_spec.is_empty() {
        bail!("no model set. Run `umbra setup` to choose one, pass -m provider/model, for example -m anthropic/claude-haiku-5-5 or -m local/qwen, or set model in ~/.umbra/config.toml");
    }
    match model_spec.split_once('/') {
        Some((provider, model)) => Ok((provider, model)),
        None if model_spec.starts_with("claude") => Ok(("anthropic", model_spec)),
        None => bail!("model '{model_spec}' needs a provider prefix, for example local/{model_spec}"),
    }
}

/// Runs a model call, retrying retryable failures with exponential backoff: waits of 4, 8, 16,
/// 32 then 60 seconds, the mini-swe-agent schedule. `UMBRA_RETRY_BASE_MS` shortens the waits.
/// Ctrl+C during a wait ends the retries.
/// @param max_retries - how many times to retry after the first attempt
/// @param call - the request to make
pub fn with_retries<T>(max_retries: u32, mut call: impl FnMut() -> Result<T, ProviderError>) -> Result<T, ProviderError> {
    let base_ms: u64 = std::env::var("UMBRA_RETRY_BASE_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(4000);
    let mut attempt = 0;
    loop {
        match call() {
            Ok(value) => return Ok(value),
            Err(error) if error.retryable && attempt < max_retries => {
                let wait = (base_ms.saturating_mul(1 << attempt.min(6))).min(60_000);
                eprintln!("umbra: model call failed ({}), retrying in {:.1}s", error.message.lines().next().unwrap_or(""), wait as f64 / 1000.0);
                if !interrupt::sleep(Duration::from_millis(wait)) {
                    return Err(ProviderError::interrupted());
                }
                attempt += 1;
            }
            Err(error) => return Err(error),
        }
    }
}

/// Returns the configured retry count, 9 by default (10 attempts, like mini-swe-agent).
/// @param config - the provider settings
pub fn retry_count(config: &ProviderConfig) -> u32 {
    config.max_retries.unwrap_or(9)
}

/// Copies the provider's `extra_body` fields into a request body.
/// @param body - the request body being built
/// @param config - the provider settings
pub fn apply_extra_body(body: &mut Value, config: &ProviderConfig) {
    if let Value::Object(map) = body {
        for (key, value) in &config.extra_body {
            map.insert(key.clone(), value.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_models_are_offered_only_on_the_makers_own_api() {
        let mut config = UmbraConfig::default();
        config.providers.insert("direct".into(), ProviderConfig { kind: "anthropic".into(), base_url: "https://api.anthropic.com".into(), api_key: "k".into(), ..Default::default() });
        config.providers.insert("gateway".into(), ProviderConfig { kind: "anthropic".into(), base_url: "https://gateway.example.com".into(), api_key: "k".into(), ..Default::default() });
        let offered = offered_models(&config);
        assert!(offered.contains(&"direct/claude-haiku-5-5".to_string()), "{offered:?}");
        assert!(!offered.iter().any(|m| m.starts_with("gateway/")), "{offered:?}");
    }

    #[test]
    fn an_http_error_names_the_host_that_refused_it() {
        let error = ProviderError::from_status(401, "{\"message\":\"Unauthorized\"}").naming_host("https://gateway.example.com/api/llm/v1/messages");
        assert!(error.message.starts_with("HTTP 401 from gateway.example.com: "), "{}", error.message);
        let again = error.naming_host("https://other.example.com");
        assert!(!again.message.contains("other.example.com"), "{}", again.message);
        assert_eq!(ProviderError::network("timed out").naming_host("http://x").message, "timed out");
    }
}
