//! The effort levels each model family takes, and how a level is sent to it. Read from each model
//! maker's documentation: Anthropic's effort page, OpenAI's reasoning guide and model pages, Z.ai,
//! DeepSeek, Kimi, Google's OpenAI compatibility page, Alibaba Model Studio, OpenRouter and Ollama.
//! The table is plain data; `services::providers::effort` writes a level into a request.

/// Every effort word Umbra knows, from the least thinking to the most.
pub const LEVELS: &[&str] = &["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/// The word that clears a session's level, so the provider's own settings apply.
pub const DEFAULT: &str = "default";

/// How a level reaches the model.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EffortWire {
    /// Anthropic: `output_config.effort`.
    OutputConfig,
    /// OpenAI compatible: the top level `reasoning_effort` string.
    ReasoningEffort,
    /// `reasoning_effort`, with `none` sent as `thinking.type = disabled` (DeepSeek).
    ReasoningOrThinkingOff,
    /// Only thinking on or off, as `thinking.type` (GLM before 5.2, Kimi K2).
    ThinkingSwitch,
    /// A Qwen style chat template on a server on this machine: thinking on or off and a token budget.
    LocalThinking,
    /// Qwen on Alibaba Model Studio: top level `enable_thinking` and `thinking_budget`.
    QwenCloud,
    /// OpenRouter: `reasoning.effort`.
    OpenRouter,
    /// Nothing is sent (the replay provider).
    Ignored,
}

/// What one model takes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EffortProfile {
    /// The family's name, shown in messages.
    pub family: &'static str,
    /// The levels the model takes, from the least to the most.
    pub levels: &'static [&'static str],
    /// The level the model uses when none is sent, when its maker says.
    pub default: Option<&'static str>,
    pub wire: EffortWire,
    /// False when Umbra does not know the model and the levels are a guess.
    pub known: bool,
}

const FIVE: &[&str] = &["low", "medium", "high", "xhigh", "max"];
const SIX: &[&str] = &["none", "low", "medium", "high", "xhigh", "max"];
const THREE: &[&str] = &["low", "medium", "high"];
const LOW_HIGH_MAX: &[&str] = &["low", "high", "max"];
const SWITCH: &[&str] = &["none", "high"];
const THINKING: &[&str] = &["none", "low", "medium", "high"];

/// One row of the table: the model ids it matches, by prefix after the vendor prefix is removed.
struct Family {
    name: &'static str,
    prefixes: &'static [&'static str],
    levels: &'static [&'static str],
    default: Option<&'static str>,
    wire: EffortWire,
}

/// The families, the more specific prefixes first. The wire is the one the maker's own API takes;
/// `profile` replaces it for OpenRouter and for a server on this machine.
const FAMILIES: &[Family] = &[
    Family { name: "Claude Opus 4.5", prefixes: &["claude-opus-4-5"], levels: THREE, default: Some("high"), wire: EffortWire::OutputConfig },
    Family { name: "Claude 4.6", prefixes: &["claude-opus-4-6", "claude-sonnet-4-6"], levels: &["low", "medium", "high", "max"], default: Some("high"), wire: EffortWire::OutputConfig },
    Family { name: "Claude Opus 5.5", prefixes: &["claude-opus-5-5"], levels: FIVE, default: Some("medium"), wire: EffortWire::OutputConfig },
    Family { name: "Claude Haiku 5.5", prefixes: &["claude-haiku-5-5"], levels: FIVE, default: Some("medium"), wire: EffortWire::OutputConfig },
    Family { name: "Claude before 4.5", prefixes: &["claude-haiku", "claude-3", "claude-opus-4-0", "claude-opus-4-1", "claude-opus-4-2", "claude-sonnet-4-0", "claude-sonnet-4-2", "claude-sonnet-4-5"], levels: &[], default: None, wire: EffortWire::OutputConfig },
    Family { name: "Claude", prefixes: &["claude-fable", "claude-mythos", "claude-opus", "claude-sonnet"], levels: FIVE, default: Some("high"), wire: EffortWire::OutputConfig },
    Family { name: "GPT-6 Astra and Sol", prefixes: &["gpt-6-astra", "gpt-6.1-astra", "gpt-6.2-astra", "gpt-6-sol", "gpt-6.1-sol", "gpt-6.2-sol"], levels: FIVE, default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-6", prefixes: &["gpt-6"], levels: SIX, default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-5.5 and 5.6", prefixes: &["gpt-5.5", "gpt-5.6"], levels: FIVE, default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-5.2", prefixes: &["gpt-5.2", "gpt-5.3", "gpt-5.4"], levels: &["none", "low", "medium", "high", "xhigh"], default: Some("none"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-5.1", prefixes: &["gpt-5.1"], levels: &["none", "low", "medium", "high"], default: Some("none"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-5", prefixes: &["gpt-5"], levels: &["minimal", "low", "medium", "high"], default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "OpenAI o series", prefixes: &["o1", "o3", "o4"], levels: THREE, default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "gpt-oss", prefixes: &["gpt-oss"], levels: THREE, default: Some("medium"), wire: EffortWire::ReasoningEffort },
    Family { name: "GPT-4", prefixes: &["gpt-4", "gpt-3"], levels: &[], default: None, wire: EffortWire::ReasoningEffort },
    Family { name: "GLM 5.3 and later", prefixes: &["glm-5.3", "glm-5.4", "glm-5.5", "glm-6"], levels: LOW_HIGH_MAX, default: Some("max"), wire: EffortWire::ReasoningEffort },
    Family { name: "GLM 5.2", prefixes: &["glm-5.2"], levels: &["none", "minimal", "low", "medium", "high", "xhigh", "max"], default: Some("max"), wire: EffortWire::ReasoningEffort },
    Family { name: "GLM", prefixes: &["glm-"], levels: SWITCH, default: Some("high"), wire: EffortWire::ThinkingSwitch },
    Family { name: "DeepSeek", prefixes: &["deepseek"], levels: &["none", "low", "high", "max"], default: Some("high"), wire: EffortWire::ReasoningOrThinkingOff },
    Family { name: "Kimi K3", prefixes: &["kimi-k3"], levels: LOW_HIGH_MAX, default: Some("max"), wire: EffortWire::ReasoningEffort },
    Family { name: "Kimi K2", prefixes: &["kimi-k2"], levels: SWITCH, default: Some("high"), wire: EffortWire::ThinkingSwitch },
    Family { name: "Gemini 2.5", prefixes: &["gemini-2.5", "gemini-2"], levels: &["none", "low", "medium", "high"], default: None, wire: EffortWire::ReasoningEffort },
    Family { name: "Gemini", prefixes: &["gemini-"], levels: THREE, default: None, wire: EffortWire::ReasoningEffort },
    Family { name: "Qwen", prefixes: &["qwen", "qwq"], levels: THINKING, default: Some("high"), wire: EffortWire::QwenCloud },
];

/// The order of a level among every level Umbra knows, or None for a word that is not a level.
/// @param level - the word
pub fn rank(level: &str) -> Option<usize> {
    LEVELS.iter().position(|l| *l == level)
}

/// Returns true for a host on this machine.
/// @param base_url - the provider's address
fn is_local(base_url: &str) -> bool {
    let url = base_url.to_lowercase();
    url.contains("://localhost") || url.contains("://127.0.0.1") || url.contains("://[::1]") || url.contains("://0.0.0.0")
}

/// The model id as the table matches it: lowercase, after the last `/` (OpenRouter ids such as
/// `openai/gpt-5` and Ollama tags such as `library/qwen3`), and without an Ollama `:tag`.
/// @param model - the model id
fn bare_model(model: &str) -> String {
    let lower = model.trim().to_lowercase();
    let last = lower.rsplit('/').next().unwrap_or(&lower).to_string();
    last.split(':').next().unwrap_or(&last).to_string()
}

/// The family a model id belongs to, or None.
/// @param model - the bare model id
fn family_of(model: &str) -> Option<&'static Family> {
    FAMILIES.iter().find(|f| f.prefixes.iter().any(|p| model.starts_with(p)))
}

/// What a model takes, given the provider kind and address that serve it. A model Umbra does not
/// know gets a guessed profile with `known` false.
/// @param kind - the provider kind: `anthropic`, `openai` or `replay`
/// @param base_url - the provider's address
/// @param model - the model id sent to the API
pub fn profile(kind: &str, base_url: &str, model: &str) -> EffortProfile {
    if kind == "replay" {
        return EffortProfile { family: "replay", levels: LEVELS, default: None, wire: EffortWire::Ignored, known: true };
    }
    let bare = bare_model(model);
    let family = family_of(&bare);
    let openrouter = base_url.to_lowercase().contains("openrouter.ai");
    let local = is_local(base_url);
    match (family, kind) {
        (_, _) if openrouter => EffortProfile { family: family.map_or("OpenRouter", |f| f.name), levels: family.map(|f| f.levels).filter(|l| !l.is_empty()).unwrap_or(LEVELS), default: family.and_then(|f| f.default), wire: EffortWire::OpenRouter, known: family.is_some() },
        (Some(f), "anthropic") if f.wire == EffortWire::OutputConfig => EffortProfile { family: f.name, levels: f.levels, default: f.default, wire: f.wire, known: true },
        (_, "anthropic") => EffortProfile { family: "Claude", levels: FIVE, default: None, wire: EffortWire::OutputConfig, known: false },
        (Some(f), _) if local && (f.wire == EffortWire::QwenCloud || f.wire == EffortWire::ThinkingSwitch) => EffortProfile { family: f.name, levels: THINKING, default: Some("high"), wire: EffortWire::LocalThinking, known: true },
        (Some(f), _) if f.wire != EffortWire::OutputConfig => EffortProfile { family: f.name, levels: f.levels, default: f.default, wire: f.wire, known: true },
        _ if local => EffortProfile { family: "a model on this machine", levels: THINKING, default: None, wire: EffortWire::LocalThinking, known: false },
        _ => EffortProfile { family: "an OpenAI compatible model", levels: THREE, default: None, wire: EffortWire::ReasoningEffort, known: false },
    }
}

/// The level to send for a wanted one: the level itself when the model takes it, otherwise the
/// highest level the model takes below it, otherwise the model's lowest level. A level that asks
/// for some thinking never becomes `none`: it goes to the lowest level above `none` instead, so
/// `low` on a model that only switches thinking on or off turns it on. None for `default`, an
/// empty value, a word that is not a level, or a model that takes no level.
/// @param profile - what the model takes
/// @param wanted - the level asked for
pub fn fit(profile: &EffortProfile, wanted: &str) -> Option<&'static str> {
    let wanted = wanted.trim().to_lowercase();
    let wanted_rank = rank(&wanted)?;
    if let Some(level) = profile.levels.iter().find(|l| **l == wanted) {
        return Some(level);
    }
    let thinking: Vec<&'static str> = profile.levels.iter().copied().filter(|l| *l != "none").collect();
    let below = thinking.iter().rev().find(|l| rank(l).is_some_and(|r| r < wanted_rank));
    below.or_else(|| thinking.first()).or_else(|| profile.levels.first()).copied()
}

/// Reads an effort setting from the command line or a command: a level, or `default`, which is
/// returned as an empty string. Case is ignored.
/// @param text - what was typed
pub fn parse_setting(text: &str) -> Result<String, String> {
    let word = text.trim().to_lowercase();
    match word.as_str() {
        "" | DEFAULT => Ok(String::new()),
        level if rank(level).is_some() => Ok(word),
        _ => Err(format!("unknown effort '{}'. Use {} or default", text.trim(), LEVELS.join(", "))),
    }
}

/// Checks a level typed for the model in use, for `/effort`. Returns the setting to keep: empty
/// for `default`, otherwise the level. A model Umbra knows refuses a level it does not take, with
/// the levels it does; a guessed profile takes any level and the provider sends the nearest one.
/// @param profile - what the model takes
/// @param model - the model id, for the message
/// @param text - what was typed
pub fn check_for_model(profile: &EffortProfile, model: &str, text: &str) -> Result<String, String> {
    let setting = parse_setting(text)?;
    if setting.is_empty() {
        return Ok(setting);
    }
    if profile.levels.is_empty() {
        return Err(format!("{model} takes no effort level"));
    }
    if profile.known && !profile.levels.contains(&setting.as_str()) {
        return Err(format!("{model} does not take effort {setting}. It takes {}", profile.levels.join(", ")));
    }
    Ok(setting)
}

/// What a level does for a wire, for the picker and the popup.
/// @param wire - how the level is sent
/// @param level - the level
pub fn describe(wire: EffortWire, level: &str) -> String {
    match (wire, level) {
        (_, DEFAULT) => "send nothing; the provider's own settings apply".into(),
        (EffortWire::OutputConfig, _) => format!("output_config.effort = {level}"),
        (EffortWire::ReasoningEffort, _) => format!("reasoning_effort = {level}"),
        (EffortWire::ReasoningOrThinkingOff | EffortWire::ThinkingSwitch, "none") => "thinking off".into(),
        (EffortWire::ReasoningOrThinkingOff, _) => format!("reasoning_effort = {level}"),
        (EffortWire::ThinkingSwitch, _) => "thinking on".into(),
        (EffortWire::LocalThinking | EffortWire::QwenCloud, "none") => "thinking off".into(),
        (EffortWire::LocalThinking | EffortWire::QwenCloud, _) => match thinking_budget(level) {
            Some(budget) => format!("thinking on, at most {budget} reasoning tokens"),
            None => "thinking on, no budget".into(),
        },
        (EffortWire::OpenRouter, _) => format!("reasoning.effort = {level}"),
        (EffortWire::Ignored, _) => "nothing is sent".into(),
    }
}

/// The reasoning budget a thinking level stands for on a Qwen style model: 2,000 tokens for `low`,
/// 8,000 for `medium`, and none for `high`. Both stay below the 16,000 token reply limit Umbra
/// sends to a server on this machine.
/// @param level - the level
pub fn thinking_budget(level: &str) -> Option<u32> {
    match level {
        "minimal" | "low" => Some(2_000),
        "medium" => Some(8_000),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const API: &str = "https://api.example.com/v1";

    #[test]
    fn claude_models_take_the_levels_anthropic_lists() {
        let opus = profile("anthropic", "https://api.anthropic.com", "claude-opus-5-5");
        assert_eq!((opus.levels, opus.default, opus.wire), (FIVE, Some("medium"), EffortWire::OutputConfig));
        assert_eq!(profile("anthropic", "", "claude-sonnet-5-5").default, Some("high"));
        assert_eq!(profile("anthropic", "", "claude-opus-4-6").levels, &["low", "medium", "high", "max"]);
        assert_eq!(profile("anthropic", "", "claude-opus-4-5-20251101").levels, THREE);
        assert!(profile("anthropic", "", "claude-haiku-4-5").levels.is_empty(), "Haiku 4.5 takes no effort");
        assert!(!profile("anthropic", "", "some-gateway-model").known);
    }

    #[test]
    fn openai_models_take_their_own_sets() {
        assert_eq!(profile("openai", "https://api.openai.com/v1", "gpt-5").levels, &["minimal", "low", "medium", "high"]);
        assert_eq!(profile("openai", API, "gpt-5.1").levels, &["none", "low", "medium", "high"]);
        assert_eq!(profile("openai", API, "gpt-5.2-codex").levels, &["none", "low", "medium", "high", "xhigh"]);
        assert_eq!(profile("openai", API, "gpt-6.2-sol").levels, FIVE);
        assert_eq!(profile("openai", API, "gpt-6.1-terra").levels, SIX);
        assert_eq!(profile("openai", API, "o3").levels, THREE);
        assert!(profile("openai", API, "gpt-4o").levels.is_empty());
        assert_eq!(profile("openai", API, "gpt-5").wire, EffortWire::ReasoningEffort);
    }

    #[test]
    fn open_models_get_their_makers_wire() {
        let glm = profile("openai", "https://api.z.ai/api/paas/v4", "glm-4.6");
        assert_eq!((glm.levels, glm.wire), (SWITCH, EffortWire::ThinkingSwitch));
        assert_eq!(profile("openai", API, "glm-5.3").levels, LOW_HIGH_MAX);
        assert_eq!(profile("openai", API, "deepseek-v4-pro").wire, EffortWire::ReasoningOrThinkingOff);
        assert_eq!(profile("openai", API, "kimi-k3.1-pro").levels, LOW_HIGH_MAX);
        assert_eq!(profile("openai", API, "qwen3-max").wire, EffortWire::QwenCloud);
        assert_eq!(profile("openai", API, "gemini-2.5-pro").levels, &["none", "low", "medium", "high"]);
    }

    #[test]
    fn a_server_on_this_machine_thinks_on_or_off_with_a_budget() {
        let qwen = profile("openai", "http://localhost:8080/v1", "ninfer-qwen38");
        assert_eq!((qwen.levels, qwen.wire), (THINKING, EffortWire::LocalThinking));
        assert!(!qwen.known, "an unknown local name is a guess");
        assert!(profile("openai", "http://127.0.0.1:8080/v1", "qwen3.6-27b").known);
        assert_eq!(profile("openai", "http://localhost:11434/v1", "gpt-oss:20b").wire, EffortWire::ReasoningEffort, "gpt-oss on Ollama takes reasoning_effort");
    }

    #[test]
    fn openrouter_takes_reasoning_effort_for_any_model() {
        let claude = profile("openai", "https://openrouter.ai/api/v1", "anthropic/claude-opus-5-5");
        assert_eq!((claude.levels, claude.wire), (FIVE, EffortWire::OpenRouter));
        assert_eq!(profile("openai", "https://openrouter.ai/api/v1", "someone/new-model").levels, LEVELS);
    }

    #[test]
    fn fit_falls_to_the_nearest_level_below() {
        let gpt51 = profile("openai", API, "gpt-5.1");
        assert_eq!(fit(&gpt51, "xhigh"), Some("high"));
        assert_eq!(fit(&gpt51, "max"), Some("high"));
        assert_eq!(fit(&gpt51, "MEDIUM"), Some("medium"));
        let deepseek = profile("openai", API, "deepseek-chat");
        assert_eq!(fit(&deepseek, "medium"), Some("low"));
        assert_eq!(fit(&deepseek, "minimal"), Some("low"), "some thinking is not none");
        assert_eq!(fit(&profile("openai", API, "glm-4.6"), "low"), Some("high"), "low turns thinking on");
        let sol = profile("openai", API, "gpt-6-sol");
        assert_eq!(fit(&sol, "none"), Some("low"), "below the lowest level is the lowest level");
        assert_eq!(fit(&sol, "default"), None);
        assert_eq!(fit(&sol, "turbo"), None);
        assert_eq!(fit(&profile("openai", API, "gpt-4o"), "high"), None);
    }

    #[test]
    fn checks_a_typed_level_against_the_model() {
        let gpt51 = profile("openai", API, "gpt-5.1");
        assert_eq!(check_for_model(&gpt51, "gpt-5.1", "High"), Ok("high".into()));
        assert_eq!(check_for_model(&gpt51, "gpt-5.1", "default"), Ok(String::new()));
        assert_eq!(check_for_model(&gpt51, "gpt-5.1", "xhigh"), Err("gpt-5.1 does not take effort xhigh. It takes none, low, medium, high".into()));
        assert!(check_for_model(&gpt51, "gpt-5.1", "turbo").unwrap_err().starts_with("unknown effort 'turbo'"));
        let guessed = profile("openai", API, "my-model");
        assert_eq!(check_for_model(&guessed, "my-model", "max"), Ok("max".into()), "a guess takes any level");
        assert_eq!(check_for_model(&profile("openai", API, "gpt-4o"), "gpt-4o", "high"), Err("gpt-4o takes no effort level".into()));
    }

    #[test]
    fn describes_what_each_level_sends() {
        assert_eq!(describe(EffortWire::OutputConfig, "high"), "output_config.effort = high");
        assert_eq!(describe(EffortWire::LocalThinking, "medium"), "thinking on, at most 8000 reasoning tokens");
        assert_eq!(describe(EffortWire::LocalThinking, "none"), "thinking off");
        assert_eq!(describe(EffortWire::ThinkingSwitch, "high"), "thinking on");
    }
}
