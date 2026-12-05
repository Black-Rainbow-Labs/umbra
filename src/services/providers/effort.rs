//! Writes a session's effort level into the settings of one provider instance, in the field the
//! model's maker reads (`models::effort` says which). The settings are a copy made for the
//! provider being built, so nothing is written to a config file.

use serde_json::json;

use crate::models::config::{ProviderConfig, UmbraConfig};
use crate::models::effort::{fit, profile, thinking_budget, EffortProfile, EffortWire, DEFAULT};

/// What the model a session uses takes, and its model id: the profile for the provider and model
/// a `provider/model` string or a named model stands for. None when the string names no provider
/// in the config.
/// @param config - the session's config
/// @param spec - a model name from `[models]` or a `provider/model` string
pub fn profile_for_spec(config: &UmbraConfig, spec: &str) -> Option<(EffortProfile, String)> {
    let resolved = super::resolve_model(config, spec);
    let (provider_name, model) = super::split_model_spec(&resolved).ok()?;
    let provider = config.providers.get(provider_name)?;
    Some((profile(&provider.kind, &provider.base_url, model), model.to_string()))
}

/// The level the session's provider sends now, for the header: empty when it sends none.
/// @param config - the session's config, whose `effort` is the setting
/// @param spec - the model in use
pub fn shown_level(config: &UmbraConfig, spec: &str) -> String {
    let resolved = super::resolve_model(config, spec);
    let Ok((provider_name, model)) = super::split_model_spec(&resolved) else { return String::new() };
    let Some(provider) = config.providers.get(provider_name) else { return String::new() };
    sent_level(provider, model, &config.effort).1.unwrap_or_default().to_string()
}

/// The level a provider sends for the session's effort setting, with the profile that decided
/// it. None when the setting is empty or `default`, or the model takes no level.
/// @param provider - the provider's settings
/// @param model - the model id sent to the API
/// @param effort - the session's effort setting
pub fn sent_level(provider: &ProviderConfig, model: &str, effort: &str) -> (EffortProfile, Option<&'static str>) {
    let profile = profile(&provider.kind, &provider.base_url, model);
    let wanted = effort.trim();
    let level = if wanted.is_empty() || wanted == DEFAULT { None } else { fit(&profile, wanted) };
    (profile, level)
}

/// Returns a copy of the provider settings with the session's effort level written in. An empty
/// or `default` setting returns the settings unchanged.
/// @param provider - the provider's settings
/// @param model - the model id sent to the API
/// @param effort - the session's effort setting
pub fn with_effort(provider: &ProviderConfig, model: &str, effort: &str) -> ProviderConfig {
    let mut config = provider.clone();
    let (profile, level) = sent_level(provider, model, effort);
    if let Some(level) = level {
        apply(&mut config, profile.wire, level);
    }
    config
}

/// Writes one level into the settings for a wire.
/// @param config - the provider settings copy
/// @param wire - how the level is sent
/// @param level - the level, one the model takes
fn apply(config: &mut ProviderConfig, wire: EffortWire, level: &str) {
    match wire {
        EffortWire::OutputConfig => config.effort = Some(level.to_string()),
        EffortWire::ReasoningEffort => set_body(config, "reasoning_effort", json!(level)),
        EffortWire::ReasoningOrThinkingOff if level == "none" => set_body(config, "thinking", json!({ "type": "disabled" })),
        EffortWire::ReasoningOrThinkingOff => {
            set_body(config, "thinking", json!({ "type": "enabled" }));
            set_body(config, "reasoning_effort", json!(level));
        }
        EffortWire::ThinkingSwitch => set_body(config, "thinking", json!({ "type": if level == "none" { "disabled" } else { "enabled" } })),
        EffortWire::LocalThinking => {
            config.thinking = Some(if level == "none" { "off" } else { "on" }.to_string());
            config.reasoning_budget = if level == "none" { None } else { thinking_budget(level) };
            config.reasoning_budget_after_change = None;
        }
        EffortWire::QwenCloud => {
            set_body(config, "enable_thinking", json!(level != "none"));
            match thinking_budget(level).filter(|_| level != "none") {
                Some(budget) => set_body(config, "thinking_budget", json!(budget)),
                None => {
                    config.extra_body.remove("thinking_budget");
                }
            }
        }
        EffortWire::OpenRouter => set_body(config, "reasoning", json!({ "effort": level })),
        EffortWire::Ignored => {}
    }
}

/// Sets one field of the request body the provider merges into every request.
/// @param config - the provider settings copy
/// @param key - the field
/// @param value - its value
fn set_body(config: &mut ProviderConfig, key: &str, value: serde_json::Value) {
    config.extra_body.insert(key.to_string(), value);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Provider settings of a kind at an address.
    /// @param kind - the provider kind
    /// @param url - the address
    fn provider(kind: &str, url: &str) -> ProviderConfig {
        ProviderConfig { kind: kind.into(), base_url: url.into(), ..Default::default() }
    }

    #[test]
    fn claude_gets_output_config_effort() {
        let config = with_effort(&provider("anthropic", "https://api.anthropic.com"), "claude-opus-5-5", "xhigh");
        assert_eq!(config.effort.as_deref(), Some("xhigh"));
        assert!(config.extra_body.is_empty());
    }

    #[test]
    fn openai_gets_reasoning_effort_fitted_to_the_model() {
        let config = with_effort(&provider("openai", "https://api.openai.com/v1"), "gpt-5.1", "max");
        assert_eq!(config.extra_body["reasoning_effort"], json!("high"));
    }

    #[test]
    fn deepseek_none_turns_thinking_off() {
        let off = with_effort(&provider("openai", "https://api.deepseek.com"), "deepseek-v4-pro", "none");
        assert_eq!(off.extra_body["thinking"], json!({ "type": "disabled" }));
        assert!(!off.extra_body.contains_key("reasoning_effort"));
        let on = with_effort(&provider("openai", "https://api.deepseek.com"), "deepseek-v4-pro", "max");
        assert_eq!(on.extra_body["reasoning_effort"], json!("max"));
    }

    #[test]
    fn glm_before_5_2_only_switches_thinking() {
        let config = with_effort(&provider("openai", "https://api.z.ai/api/paas/v4"), "glm-4.6", "low");
        assert_eq!(config.extra_body["thinking"], json!({ "type": "enabled" }), "low is fitted to on, the only level above none");
    }

    #[test]
    fn a_local_qwen_gets_thinking_and_a_budget() {
        let base = ProviderConfig { reasoning_budget_after_change: Some(4000), ..provider("openai", "http://localhost:8080/v1") };
        let medium = with_effort(&base, "qwen3.6-27b", "medium");
        assert_eq!((medium.thinking.as_deref(), medium.reasoning_budget, medium.reasoning_budget_after_change), (Some("on"), Some(8000), None));
        let none = with_effort(&base, "qwen3.6-27b", "none");
        assert_eq!((none.thinking.as_deref(), none.reasoning_budget), (Some("off"), None));
        let high = with_effort(&base, "qwen3.6-27b", "high");
        assert_eq!((high.thinking.as_deref(), high.reasoning_budget), (Some("on"), None));
    }

    #[test]
    fn qwen_on_model_studio_gets_top_level_fields() {
        let config = with_effort(&provider("openai", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1"), "qwen3-max", "low");
        assert_eq!((config.extra_body["enable_thinking"].clone(), config.extra_body["thinking_budget"].clone()), (json!(true), json!(2000)));
    }

    #[test]
    fn openrouter_gets_reasoning_effort_in_an_object() {
        let config = with_effort(&provider("openai", "https://openrouter.ai/api/v1"), "openai/gpt-5", "high");
        assert_eq!(config.extra_body["reasoning"], json!({ "effort": "high" }));
    }

    #[test]
    fn default_and_empty_change_nothing() {
        let base = provider("anthropic", "https://api.anthropic.com");
        assert_eq!(with_effort(&base, "claude-opus-5-5", "default").effort, None);
        assert_eq!(with_effort(&base, "claude-opus-5-5", "").effort, None);
    }
}
