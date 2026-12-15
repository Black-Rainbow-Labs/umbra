//! The fixed lists of feature names the usage statistics may send, and how a tool result or a
//! model error is judged. A name the user typed is never sent: a custom slash command is sent as
//! `/custom`, a skill as `/skill`, and a tool from an MCP server as `mcp`.

use crate::models::action::{Action, Observation};
use crate::models::config::UmbraConfig;
use crate::models::telemetry::ErrorKind;
use crate::services::edit_tool_service::is_edit;
use crate::services::environment::local::INTERRUPTED_COMMAND;
use crate::services::mcp::client::INTERRUPTED_MCP_CALL;
use crate::services::providers::{resolve_model, ProviderError};
use crate::services::tool_search_service::{is_tool_search, BUILTIN_SERVER};

/// The subcommands, sent as `command` features.
pub const SUBCOMMANDS: &[&str] = &["run", "skills", "instructions", "commands", "mcp", "config", "models", "session", "update", "prompt", "sessions", "resume", "export", "acp", "setup", "memory", "hooks"];
/// The slash commands, sent as `command` features. `/custom` and `/skill` stand for every custom
/// command and skill.
pub const SLASH_COMMANDS: &[&str] = &["/config", "/model", "/mcp", "/mode", "/clear", "/compact", "/resume", "/skills", "/update", "/remember", "/forget", "/hooks", "/help", "/quit", "/custom", "/skill"];
/// The tools, sent as `tool` features. `mcp` stands for every tool of an MCP server.
pub const TOOLS: &[&str] = &["bash", "edit", "tool_search", "recall", "remember", "task", "mcp"];
/// Where the model server runs, sent as `provider_kind` features.
pub const PROVIDER_KINDS: &[&str] = &["local", "remote"];

/// The name from a fixed list that equals `name`, or the list's fallback.
/// @param list - the fixed list
/// @param name - the name to find
/// @param fallback - the name sent when `name` is not in the list
fn fixed(list: &'static [&'static str], name: &str, fallback: &'static str) -> &'static str {
    list.iter().copied().find(|known| *known == name).unwrap_or(fallback)
}

/// The `command` feature for a subcommand.
/// @param name - the subcommand as clap names it
pub fn subcommand(name: &str) -> &'static str {
    fixed(SUBCOMMANDS, name, "run")
}

/// The `command` feature for a typed slash command: the built in command's name, else `/skill`
/// for a skill and `/custom` for a custom command.
/// @param builtin - the built in command's name, when the line was one
/// @param is_skill - true when the line named a skill
pub fn slash_command(builtin: Option<&str>, is_skill: bool) -> &'static str {
    match builtin {
        Some("exit") => "/quit",
        Some(name) => fixed(SLASH_COMMANDS, &format!("/{name}"), "/custom"),
        None if is_skill => "/skill",
        None => "/custom",
    }
}

/// The `tool` feature for an action.
/// @param action - the action the model asked for
pub fn tool(action: &Action) -> &'static str {
    match action {
        Action::Bash { .. } => "bash",
        Action::Mcp { server, tool, .. } if is_edit(server, tool) => "edit",
        Action::Mcp { server, tool, .. } if is_tool_search(server, tool) => "tool_search",
        Action::Mcp { server, tool, .. } if crate::services::task_tool_service::is_task(server, tool) => "task",
        Action::Mcp { server, tool, .. } if server == BUILTIN_SERVER && (tool == "recall" || tool == "remember") => fixed(TOOLS, tool, "mcp"),
        Action::Mcp { .. } => "mcp",
    }
}

/// Why a tool result failed, or None when it worked, when the person interrupted it, or when a
/// command ran and only its own exit code was not 0 (the agent reads that as a normal result).
/// @param action - the action
/// @param observation - its result
pub fn tool_error(action: &Action, observation: &Observation) -> Option<ErrorKind> {
    let info = observation.exception_info.as_str();
    if info.starts_with(INTERRUPTED_COMMAND) || info.starts_with(INTERRUPTED_MCP_CALL) {
        return None;
    }
    if observation.blocked_path.is_some() {
        return Some(ErrorKind::InvalidInput);
    }
    if info.is_empty() {
        let sub_task = matches!(action, Action::Mcp { server, tool, .. } if server == BUILTIN_SERVER && tool == "task");
        let tool_failed = matches!(action, Action::Mcp { .. }) && observation.returncode != 0 && !sub_task;
        return tool_failed.then_some(if matches!(action, Action::Mcp { server, .. } if server == BUILTIN_SERVER) { ErrorKind::InvalidInput } else { ErrorKind::Internal });
    }
    Some(error_kind_of(action, info))
}

/// The kind of a failure that has an error text.
/// @param action - the action
/// @param info - the error text, read here and never sent
fn error_kind_of(action: &Action, info: &str) -> ErrorKind {
    if info.contains("timed out") {
        ErrorKind::Timeout
    } else if info.contains("could not start") {
        ErrorKind::Io
    } else if info.starts_with("MCP call") || info.starts_with("MCP server") {
        ErrorKind::Network
    } else if matches!(action, Action::Mcp { server, .. } if server == BUILTIN_SERVER) {
        ErrorKind::InvalidInput
    } else {
        ErrorKind::Internal
    }
}

/// Why a model request failed, or None when the person interrupted it.
/// @param error - the provider's error
pub fn model_error(error: &ProviderError) -> Option<ErrorKind> {
    if error.interrupted {
        None
    } else if error.context_overflow {
        Some(ErrorKind::InvalidInput)
    } else {
        Some(ErrorKind::Network)
    }
}

/// True for a server on this machine.
/// @param url - the base URL
fn is_local_url(url: &str) -> bool {
    ["://localhost", "://127.0.0.1", "://[::1]", "://0.0.0.0"].iter().any(|host| url.contains(host))
}

/// `local` when the model runs on this machine (a local server, or a replayed script), else
/// `remote`.
/// @param config - the merged config
/// @param model_spec - the model in use
pub fn provider_kind(config: &UmbraConfig, model_spec: &str) -> &'static str {
    let resolved = resolve_model(config, model_spec);
    let name = resolved.split('/').next().unwrap_or_default();
    match config.providers.get(name) {
        Some(provider) if provider.kind == "replay" || is_local_url(&provider.base_url) => PROVIDER_KINDS[0],
        _ => PROVIDER_KINDS[1],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_outside_the_lists_are_never_sent() {
        assert_eq!(slash_command(Some("compact"), false), "/compact");
        assert_eq!(slash_command(None, true), "/skill");
        assert_eq!(slash_command(None, false), "/custom");
        assert_eq!(subcommand("models"), "models");
        let mcp = Action::Mcp { server: "github".into(), tool: "create_issue".into(), arguments: serde_json::json!({}), tool_call_id: None };
        assert_eq!(tool(&mcp), "mcp");
    }

    #[test]
    fn an_interrupt_and_a_failing_command_are_not_errors() {
        let bash = Action::Bash { command: "false".into(), tool_call_id: None, timeout: None };
        assert_eq!(tool_error(&bash, &Observation { returncode: 1, ..Default::default() }), None);
        assert_eq!(tool_error(&bash, &Observation::failed("", format!("{INTERRUPTED_COMMAND} after 1.0 seconds"))), None);
        assert_eq!(tool_error(&bash, &Observation::failed("", "Command 'x' timed out after 1 seconds")), Some(ErrorKind::Timeout));
    }
}
