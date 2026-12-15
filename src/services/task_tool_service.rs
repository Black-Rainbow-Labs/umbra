//! The `task` tool: its definition, the check of a call, the choice of the context a child starts
//! with, and the texts a child starts from (tasks/umbra-sub-agents-tdd.md, sections 6.1 to 6.4).
//! The tool is offered only when `agents.enabled` is true, so a session without it sends the same
//! requests as before.

use serde_json::{json, Value};

use super::prompt_service::render;
use super::providers::{resolve_model, split_model_spec, ToolSpec};
use super::tool_search_service::BUILTIN_SERVER;
use crate::models::config::{ProviderConfig, UmbraConfig};
use crate::models::context::McpTool;
use crate::models::sub_agent::{AgentKind, ChildSpec, ContextChoice};

/// The name of the tool.
pub const TASK_TOOL_NAME: &str = "task";

/// The directive a child with the inherited context gets as the result of its own `task` call.
const DIRECTIVE: &str = include_str!("../templates/task_directive.jinja");

/// The one user message of a child with a fresh context.
const BRIEF: &str = include_str!("../templates/task_brief.jinja");

/// The result of a later call of the same reply while a child with the inherited context runs.
pub const NOT_RUN_YET: &str = "Not run yet. This call runs after the sub task ends.";

/// The result of a child's own `task` call when `agents.directive_place` is `message`: the
/// directive follows in a user message.
pub const STARTED_NOTE: &str = "Sub task started. Its instructions follow in the next message.";

/// The result of a tool a child may not call.
pub const NOT_IN_CHILD: &str = "Not available in a sub task. Do the task yourself.";

/// The message a child gets on its last step.
pub const LAST_STEP: &str = "This is your last step. Reply now with your report: what you found or did, and what is left.";

/// The most characters of the person's messages a fresh child's brief holds.
const REQUEST_CHARS: usize = 4000;

/// The shortest prompt the tool accepts.
const MIN_PROMPT_CHARS: usize = 20;

/// The `task` tool as an MCP tool of the `umbra` server, so the parsers treat it like `edit`.
pub fn task_tool() -> McpTool {
    McpTool { server: BUILTIN_SERVER.into(), name: TASK_TOOL_NAME.into(), description: String::new(), input_schema: json!({}) }
}

/// Returns true when a call is to the `task` tool.
/// @param server - the action's server
/// @param tool - the action's tool name
pub fn is_task(server: &str, tool: &str) -> bool {
    server == BUILTIN_SERVER && tool == TASK_TOOL_NAME
}

/// The first sentence of every wording of the tool description.
const DESCRIPTION_START: &str = "Runs a sub task in a separate context and returns only its report.";

/// The last sentence of every wording of the tool description.
const DESCRIPTION_END: &str = "The result also holds the lines of each place the report cites and the files the sub task changed.";

/// The middle of the `default` wording.
const DEFAULT_MIDDLE: &str = "Use it for work that reads far more than you need to keep: a search across many files, a long log, or one item of a long list. Do a lookup or a change that takes a few commands yourself.";

/// The middle of the `use_list` wording: a list of when to use the tool.
const USE_LIST_MIDDLE: &str = "Use it when:\n- a search spans many files and you need only the places it finds\n- a log or a command's output is long and you need a few facts from it\n- each item of a long list needs reading before a short decision\n- the conversation is long and much work remains\nDo a lookup or a change that takes a few commands yourself.";

/// The middle of the `self_list` wording: a list of when to do the work yourself.
const SELF_LIST_MIDDLE: &str = "Do the work yourself when:\n- a few commands find what you need, such as a grep or reading one or two files\n- a script or a command can pull the facts you need out of many files at once\n- the work needs what you already learned in this conversation\nUse it for reading that no command can reduce and that you do not need to keep.";

/// The description of the `task` tool for a value of `agents.tool_wording`. `short` is the first
/// sentence alone. An unknown value gives the `default` wording.
/// @param wording - the value of `agents.tool_wording`
pub fn tool_description(wording: &str) -> String {
    if wording == "short" {
        return DESCRIPTION_START.to_string();
    }
    let middle = match wording {
        "use_list" => USE_LIST_MIDDLE,
        "self_list" => SELF_LIST_MIDDLE,
        _ => DEFAULT_MIDDLE,
    };
    format!("{DESCRIPTION_START} {middle} {DESCRIPTION_END}")
}

/// The `task` tool definition. The sentence on what each agent starts with follows the session's
/// context choice, so the model is told what the child knows.
/// @param explore_context - the context an `explore` child starts with in this session
/// @param general_context - the context a `general` child starts with in this session
/// @param wording - the value of `agents.tool_wording`
pub fn task_spec(explore_context: ContextChoice, general_context: ContextChoice, wording: &str) -> ToolSpec {
    let agent = format!("explore (the default) reads and searches and changes nothing. {} general may change files. {}", starts_with(explore_context), starts_with(general_context));
    ToolSpec {
        name: TASK_TOOL_NAME.into(),
        description: tool_description(wording),
        input_schema: json!({
            "type": "object",
            "properties": {
                "prompt": { "type": "string", "description": "What to find or do, and what to report back" },
                "agent": { "type": "string", "enum": ["explore", "general"], "description": agent }
            },
            "required": ["prompt"]
        }),
    }
}

/// The sentence that says what a child starts with.
/// @param context - the context choice
fn starts_with(context: ContextChoice) -> &'static str {
    match context {
        ContextChoice::Inherit => "It starts with a copy of this conversation.",
        ContextChoice::Fresh => "It starts with only your prompt and the person's request, so name the files and the limits it needs.",
    }
}

/// Checks the arguments of a `task` call and returns the agent and prompt, or the text the model
/// gets back. An unknown key, a short prompt and an unknown agent are refused.
/// @param arguments - the call's arguments
pub fn parse_task_call(arguments: &Value) -> Result<(AgentKind, String), String> {
    let Some(object) = arguments.as_object() else { return Err("The arguments must be an object with prompt and, optionally, agent.".into()) };
    if let Some(key) = object.keys().find(|key| *key != "prompt" && *key != "agent") {
        return Err(format!("Unknown argument '{key}': put the instructions in `prompt`."));
    }
    let prompt = object.get("prompt").and_then(Value::as_str).unwrap_or("").trim().to_string();
    if prompt.chars().count() < MIN_PROMPT_CHARS {
        return Err("Say what to find or do, and what to report back.".into());
    }
    let agent = match object.get("agent").and_then(Value::as_str) {
        None | Some("") => AgentKind::Explore,
        Some(name) => AgentKind::from_name(name).ok_or_else(|| format!("Unknown agent '{name}'. The agents are explore and general."))?,
    };
    Ok((agent, prompt))
}

/// Returns the settings of the provider the session's model uses, if it is in the table.
/// @param config - the session's config
pub fn provider_settings(config: &UmbraConfig) -> Option<&ProviderConfig> {
    let resolved = resolve_model(config, &config.model);
    let (name, _) = split_model_spec(&resolved).ok()?;
    config.providers.get(name)
}

/// Returns true when the provider keeps a conversation's cache while another one runs: the
/// `cache_keeps` setting, else `many` for the `anthropic` kind and for an `openai` kind server
/// that is not on this machine.
/// @param provider - the provider settings, if known
pub fn cache_keeps_many(provider: Option<&ProviderConfig>) -> bool {
    let Some(provider) = provider else { return false };
    match provider.cache_keeps.as_deref() {
        Some("many") => true,
        Some("one") => false,
        _ => provider.kind == "anthropic" || (provider.kind == "openai" && !is_local_url(&provider.base_url)),
    }
}

/// Returns true when the session's provider is the `anthropic` kind.
/// @param provider - the provider settings, if known
fn is_anthropic(provider: Option<&ProviderConfig>) -> bool {
    provider.is_some_and(|provider| provider.kind == "anthropic")
}

/// Returns true for a server on this machine.
/// @param url - the base URL
fn is_local_url(url: &str) -> bool {
    let url = url.to_lowercase();
    ["://localhost", "://127.0.0.1", "://[::1]", "://0.0.0.0"].iter().any(|host| url.contains(host))
}

/// Chooses the context a child starts with: `agents.context` when it is `inherit` or `fresh`,
/// otherwise fresh for `general` on the `anthropic` kind and inherited for `general` elsewhere, and
/// for `explore` fresh when the server keeps several conversations cached and inherited when it
/// does not (section 6.3).
/// @param config - the session's config
/// @param agent - the agent
pub fn choose_context(config: &UmbraConfig, agent: AgentKind) -> ContextChoice {
    match config.agents.context.as_str() {
        "inherit" => ContextChoice::Inherit,
        "fresh" => ContextChoice::Fresh,
        _ if agent == AgentKind::General && is_anthropic(provider_settings(config)) => ContextChoice::Fresh,
        _ if agent == AgentKind::General => ContextChoice::Inherit,
        _ if cache_keeps_many(provider_settings(config)) => ContextChoice::Fresh,
        _ => ContextChoice::Inherit,
    }
}

/// Builds the checked call: agent, prompt, context and step limit. The step limit is never more
/// than the steps the parent has left.
/// @param config - the session's config
/// @param agent - the agent
/// @param prompt - the prompt
/// @param parent_steps_left - steps the parent may still make, or None for no limit
pub fn child_spec(config: &UmbraConfig, agent: AgentKind, prompt: String, parent_steps_left: Option<u32>) -> ChildSpec {
    let own = agent.steps(&config.agents).max(1);
    let steps = parent_steps_left.map_or(own, |left| own.min(left.max(1)));
    ChildSpec { prompt, agent, context: choose_context(config, agent), steps }
}

/// The line that says what a report holds, for each agent (section 6.2).
/// @param agent - the agent
pub fn report_line(agent: AgentKind) -> &'static str {
    match agent {
        AgentKind::Explore => "Give the answer first. Name each place the main agent must read as path:line or path:start-end, at most 8. Do not paste code. Say what you checked and what you did not.",
        AgentKind::General => "Say what you changed and why, the command that checks the change and its result, and what is left undone.",
    }
}

/// Renders the directive of a child with the inherited context.
/// @param spec - the checked call
pub fn directive_text(spec: &ChildSpec) -> String {
    let vars = json!({ "prompt": spec.prompt, "read_only": spec.agent.read_only(), "report_line": report_line(spec.agent) });
    render(DIRECTIVE, &vars).unwrap_or_else(|_| spec.prompt.clone()).trim().to_string()
}

/// Renders the brief of a child with a fresh context.
/// @param spec - the checked call
/// @param request - the person's messages of this turn, or empty to leave the block out
/// @param shell_folder - the shell's folder when it is below the working directory, else empty
/// @param read_less - add the line of `agents.brief_read_less`
pub fn brief_text(spec: &ChildSpec, request: &str, shell_folder: &str, read_less: bool) -> String {
    let vars = json!({ "prompt": spec.prompt, "read_only": spec.agent.read_only(), "report_line": report_line(spec.agent), "request": cut_request(request), "shell_folder": shell_folder, "read_less": read_less });
    render(BRIEF, &vars).unwrap_or_else(|_| spec.prompt.clone()).trim().to_string()
}

/// Keeps the last `REQUEST_CHARS` characters of the person's messages, so the newest words stay.
/// @param request - the person's messages
fn cut_request(request: &str) -> String {
    let count = request.chars().count();
    if count <= REQUEST_CHARS {
        return request.trim().to_string();
    }
    request.chars().skip(count - REQUEST_CHARS).collect::<String>().trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A config whose model uses one provider of the given kind and URL.
    fn config(kind: &str, url: &str) -> UmbraConfig {
        let mut config = UmbraConfig { model: "p/m".into(), ..Default::default() };
        config.providers.insert("p".into(), ProviderConfig { kind: kind.into(), base_url: url.into(), ..Default::default() });
        config
    }

    #[test]
    fn default_wording_is_the_measured_text_and_lists_differ() {
        assert_eq!(tool_description("default"), "Runs a sub task in a separate context and returns only its report. Use it for work that reads far more than you need to keep: a search across many files, a long log, or one item of a long list. Do a lookup or a change that takes a few commands yourself. The result also holds the lines of each place the report cites and the files the sub task changed.");
        assert_eq!(tool_description("unknown"), tool_description("default"));
        assert!(tool_description("use_list").contains("Use it when:\n- a search"));
        assert!(tool_description("self_list").contains("Do the work yourself when:\n- a few commands"));
        assert_eq!(tool_description("short"), "Runs a sub task in a separate context and returns only its report.");
        assert_eq!(task_spec(ContextChoice::Fresh, ContextChoice::Inherit, "self_list").description, tool_description("self_list"));
    }

    #[test]
    fn calls_are_checked() {
        assert!(parse_task_call(&json!({ "prompt": "short" })).unwrap_err().starts_with("Say what"));
        assert!(parse_task_call(&json!({ "prompt": "find every caller of next_delay", "instructions": "x" })).unwrap_err().contains("put the instructions in `prompt`"));
        assert!(parse_task_call(&json!({ "prompt": "find every caller of next_delay", "agent": "coder" })).unwrap_err().contains("explore and general"));
        assert_eq!(parse_task_call(&json!({ "prompt": "find every caller of next_delay" })).unwrap().0, AgentKind::Explore);
        assert_eq!(parse_task_call(&json!({ "prompt": "fix every caller of next_delay", "agent": "general" })).unwrap().0, AgentKind::General);
    }

    #[test]
    fn the_context_follows_the_provider() {
        assert_eq!(choose_context(&config("anthropic", "http://127.0.0.1:9"), AgentKind::Explore), ContextChoice::Fresh);
        assert_eq!(choose_context(&config("anthropic", "https://api.anthropic.com"), AgentKind::General), ContextChoice::Fresh);
        assert_eq!(choose_context(&config("openai", "https://api.example.com/v1"), AgentKind::General), ContextChoice::Inherit);
        assert_eq!(choose_context(&config("openai", "http://localhost:8080/v1"), AgentKind::Explore), ContextChoice::Inherit);
        assert_eq!(choose_context(&config("openai", "https://api.example.com/v1"), AgentKind::Explore), ContextChoice::Fresh);
        let mut local_many = config("openai", "http://localhost:8080/v1");
        local_many.providers.get_mut("p").unwrap().cache_keeps = Some("many".into());
        assert_eq!(choose_context(&local_many, AgentKind::Explore), ContextChoice::Fresh);
        local_many.agents.context = "inherit".into();
        assert_eq!(choose_context(&local_many, AgentKind::Explore), ContextChoice::Inherit);
    }

    #[test]
    fn the_step_limit_is_never_more_than_the_parent_has_left() {
        let config = config("anthropic", "https://api.anthropic.com");
        assert_eq!(child_spec(&config, AgentKind::Explore, "x".into(), None).steps, 20);
        assert_eq!(child_spec(&config, AgentKind::General, "x".into(), Some(7)).steps, 7);
    }

    #[test]
    fn the_texts_name_the_task() {
        let spec = ChildSpec { prompt: "Find the retry cap".into(), agent: AgentKind::Explore, context: ContextChoice::Fresh, steps: 20 };
        let brief = brief_text(&spec, "make retries stop at 5 s", "", false);
        assert!(!brief.contains("Read only what the task needs"));
        assert!(brief_text(&spec, "", "", true).contains("Read only what the task needs"));
        assert!(brief.contains("<task>\nFind the retry cap\n</task>"));
        assert!(brief.contains("make retries stop at 5 s"));
        assert!(brief.contains("A command that writes is refused."));
        assert!(!brief_text(&spec, "", "", false).contains("request_from_the_person"));
        let directive = directive_text(&ChildSpec { agent: AgentKind::General, ..spec });
        assert!(directive.starts_with("Sub task started."));
        assert!(!directive.contains("refused"));
    }
}
