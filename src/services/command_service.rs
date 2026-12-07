//! Slash commands: the built in commands of the terminal, the custom commands and skills found on
//! disk, the list the command popup completes from, and what a typed line means. One function
//! decides that for the first prompt, for follow up prompts and for lines typed while the agent
//! works, so a custom command works on every prompt.

use super::context_service::{expand_slash_command, RunContext};
use super::telemetry::{self, features};
use crate::models::telemetry::Category;
use crate::ui::live::CommandEntry;

/// One built in command.
pub struct Builtin {
    pub name: &'static str,
    /// The arguments it takes, for the help text.
    pub args: &'static str,
    pub description: &'static str,
}

/// The built in commands, in the order the help lists them.
pub const BUILTINS: &[Builtin] = &[
    Builtin { name: "config", args: "", description: "Open the configuration" },
    Builtin { name: "model", args: "[name]", description: "Pick the model for this session, or switch to the named one" },
    Builtin { name: "mcp", args: "", description: "List the MCP servers and turn them on or off for this session or every session" },
    Builtin { name: "mode", args: "[confirm, yolo, human]", description: "Switch the mode, or pick one" },
    Builtin { name: "effort", args: "[level]", description: "Set how much the model thinks for this session, or pick a level" },
    Builtin { name: "clear", args: "", description: "Start a new session with an empty history; the old one stays in the resume list" },
    Builtin { name: "compact", args: "[focus]", description: "Summarize the history now" },
    Builtin { name: "plan", args: "[request, approve, cancel, edit]", description: "Plan a request before doing it, show the plan, or answer it" },
    Builtin { name: "resume", args: "", description: "Pick a saved session to continue" },
    Builtin { name: "skills", args: "", description: "Pick a skill to run" },
    Builtin { name: "update", args: "", description: "Install the newest Umbra release and restart into this session" },
    Builtin { name: "remember", args: "<text>", description: "Save a note that later sessions of this project see (memory must be on)" },
    Builtin { name: "forget", args: "<text or note id>", description: "Forget a note or a fact, and the history that holds it" },
    Builtin { name: "hooks", args: "", description: "List this session's hooks with how many times they ran and failed" },
    Builtin { name: "help", args: "", description: "List the commands and keys" },
    Builtin { name: "quit", args: "", description: "End the session" },
];

/// A built in command, read from a line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BuiltinCommand {
    Config,
    Model(Option<String>),
    Mcp,
    Mode(Option<String>),
    Effort(Option<String>),
    Clear,
    Compact(String),
    /// `/plan` and its argument: a request, `approve`, `cancel`, `edit`, or "".
    Plan(String),
    Resume(Option<String>),
    Skills,
    Update,
    Remember(String),
    Forget(String),
    Hooks,
    Help,
    Quit,
}

/// What a typed line means.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LineAction {
    Builtin(BuiltinCommand),
    /// Send this to the model: the line itself, or the custom command or skill it named.
    SendToModel(String),
}

/// Reads a built in command from a line, or None when the line is not one.
/// @param line - what the person typed
pub fn parse_builtin(line: &str) -> Option<BuiltinCommand> {
    let rest = line.trim().strip_prefix('/')?;
    let (name, argument) = rest.split_once(char::is_whitespace).map(|(n, a)| (n, a.trim())).unwrap_or((rest, ""));
    let argument = (!argument.is_empty()).then(|| argument.to_string());
    Some(match name {
        "config" => BuiltinCommand::Config,
        "model" => BuiltinCommand::Model(argument),
        "mcp" => BuiltinCommand::Mcp,
        "mode" => BuiltinCommand::Mode(argument),
        "effort" => BuiltinCommand::Effort(argument),
        "clear" => BuiltinCommand::Clear,
        "compact" => BuiltinCommand::Compact(argument.unwrap_or_default()),
        "plan" => BuiltinCommand::Plan(argument.unwrap_or_default()),
        "resume" => BuiltinCommand::Resume(argument),
        "skills" => BuiltinCommand::Skills,
        "update" => BuiltinCommand::Update,
        "remember" => BuiltinCommand::Remember(argument.unwrap_or_default()),
        "forget" => BuiltinCommand::Forget(argument.unwrap_or_default()),
        "hooks" => BuiltinCommand::Hooks,
        "help" => BuiltinCommand::Help,
        "quit" | "exit" => BuiltinCommand::Quit,
        _ => return None,
    })
}

/// What a line means: a built in command, a custom command or skill expanded into its prompt, or
/// the line itself.
/// @param line - what the person typed
/// @param context - the loaded commands and skills
pub fn handle_line(line: &str, context: &RunContext) -> LineAction {
    count_slash_command(line, context);
    match parse_builtin(line) {
        Some(command) => LineAction::Builtin(command),
        None => LineAction::SendToModel(expand_slash_command(line, context)),
    }
}

/// Counts a typed slash command for the usage statistics: a built in command by its name, and a
/// custom command or a skill only as `/custom` or `/skill`, never by the name it was given.
/// @param line - what the person typed
/// @param context - the loaded commands and skills
fn count_slash_command(line: &str, context: &RunContext) {
    let Some(rest) = line.trim().strip_prefix('/') else { return };
    let name = rest.split_whitespace().next().unwrap_or_default();
    let builtin = parse_builtin(line).is_some().then_some(name);
    let is_command = context.commands.iter().any(|c| c.name == name);
    let is_skill = !is_command && context.skills.iter().any(|s| s.name == name);
    if builtin.is_none() && !is_command && !is_skill {
        return;
    }
    let feature = features::slash_command(builtin, is_skill);
    telemetry::started(Category::Command, feature);
    telemetry::used(Category::Command, feature, None);
}

/// The custom commands and skills, for the popup and for an editor's command list. A skill with
/// the same name as a custom command is left out.
/// @param context - the loaded commands and skills
pub fn custom_entries(context: &RunContext) -> Vec<CommandEntry> {
    let mut entries: Vec<CommandEntry> = context.commands.iter().map(|c| CommandEntry { name: c.name.clone(), kind: "custom", description: first_line(&c.description, &format!("Run {}", c.path.display())) }).collect();
    for skill in &context.skills {
        if !entries.iter().any(|e| e.name == skill.name) {
            entries.push(CommandEntry { name: skill.name.clone(), kind: "skill", description: first_line(&skill.description, "A skill") });
        }
    }
    entries
}

/// Every command the popup offers: the built in commands, then the custom commands and skills.
/// A built in name wins over a custom command or skill of the same name.
/// @param context - the loaded commands and skills
pub fn command_entries(context: &RunContext) -> Vec<CommandEntry> {
    let mut entries: Vec<CommandEntry> = BUILTINS.iter().map(|b| CommandEntry { name: b.name.into(), kind: "command", description: b.description.into() }).collect();
    for entry in custom_entries(context) {
        if !entries.iter().any(|e| e.name == entry.name) {
            entries.push(entry);
        }
    }
    entries
}

/// The commands that match typed text: names that start with it first, then names that contain
/// it, ignoring case.
/// @param typed - the text after the `/`
/// @param entries - every command
pub fn complete(typed: &str, entries: &[CommandEntry]) -> Vec<CommandEntry> {
    let needle = typed.to_lowercase();
    let mut found: Vec<CommandEntry> = entries.iter().filter(|e| e.name.to_lowercase().starts_with(&needle)).cloned().collect();
    found.extend(entries.iter().filter(|e| !e.name.to_lowercase().starts_with(&needle) && e.name.to_lowercase().contains(&needle)).cloned());
    found
}

/// What the command popup shows for the input line.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Popup {
    /// The text kept in front of a chosen row: `/` for a command name, `/<command> ` for an argument.
    pub prefix: String,
    pub items: Vec<CommandEntry>,
    /// True when the rows are a command's arguments rather than command names.
    pub arguments: bool,
}

impl Popup {
    /// The text after the prefix, which the rows were matched against.
    /// @param text - the input line
    pub fn typed<'a>(&self, text: &'a str) -> &'a str {
        text.get(self.prefix.len()..).unwrap_or("")
    }

    /// The input line once a row is chosen: a command name gets a space after it, ready for its
    /// argument; an argument is the whole line.
    /// @param row - the chosen row
    pub fn completed(&self, row: &CommandEntry) -> String {
        if self.arguments { format!("{}{}", self.prefix, row.name) } else { format!("{}{} ", self.prefix, row.name) }
    }
}

/// The popup for an input line: command names while the line is `/` and one word, then the
/// choices for that command's argument once a space is typed, matched against what follows it.
/// Empty for any other line, for a command with no listed choices, and after a second word.
/// @param text - the input line
/// @param commands - every command
/// @param arguments - the choices for a command's argument, by command name
pub fn popup(text: &str, commands: &[CommandEntry], arguments: &dyn Fn(&str) -> Vec<CommandEntry>) -> Popup {
    let Some(rest) = text.strip_prefix('/') else { return Popup::default() };
    let Some((name, typed)) = rest.split_once(' ') else {
        return Popup { prefix: "/".into(), items: complete(rest, commands), arguments: false };
    };
    if name.is_empty() || typed.contains(char::is_whitespace) {
        return Popup::default();
    }
    let choices = arguments(name);
    if choices.is_empty() {
        return Popup::default();
    }
    Popup { prefix: format!("/{name} "), items: complete(typed, &choices), arguments: true }
}

/// The help text: the commands and the keys.
pub fn help_text() -> String {
    let mut lines = vec!["Commands".to_string()];
    for builtin in BUILTINS {
        let usage = if builtin.args.is_empty() { format!("/{}", builtin.name) } else { format!("/{} {}", builtin.name, builtin.args) };
        lines.push(format!("  {usage:<34} {}", builtin.description));
    }
    lines.push("  /<command> or /<skill>             run a custom command or a skill".into());
    lines.push(String::new());
    lines.push("Keys".into());
    for (keys, what) in [("Enter", "send the line"), ("Tab, Shift+Tab", "move focus through the transcript; Enter or Space opens"), ("Up, Down", "earlier prompts"), ("PageUp, PageDown, wheel", "scroll"), ("Ctrl+Home, Ctrl+End", "the top and the bottom"), ("Ctrl+A, Ctrl+E, Ctrl+K, Ctrl+W, Ctrl+U", "edit the line"), ("Esc", "close a panel, give focus back to the input"), ("Ctrl+C", "interrupt the agent"), ("drag", "select text and copy it")] {
        lines.push(format!("  {keys:<34} {what}"));
    }
    lines.join("\n")
}

/// The first line of a description, at most 200 characters, or the fallback when there is none.
/// @param text - the description
/// @param fallback - used when it is empty
fn first_line(text: &str, fallback: &str) -> String {
    let line = text.lines().next().unwrap_or("").trim();
    if line.is_empty() { fallback.to_string() } else { line.chars().take(200).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_built_in_commands_and_their_arguments() {
        assert_eq!(parse_builtin("/model opus"), Some(BuiltinCommand::Model(Some("opus".into()))));
        assert_eq!(parse_builtin("  /compact keep tests "), Some(BuiltinCommand::Compact("keep tests".into())));
        assert_eq!(parse_builtin("/mode"), Some(BuiltinCommand::Mode(None)));
        assert_eq!(parse_builtin("/effort high"), Some(BuiltinCommand::Effort(Some("high".into()))));
        assert_eq!(parse_builtin("/effort"), Some(BuiltinCommand::Effort(None)));
        assert_eq!(parse_builtin("/my-command"), None);
        assert_eq!(parse_builtin("fix the build"), None);
    }

    #[test]
    fn completes_by_prefix_then_by_substring() {
        let entries = command_entries(&RunContext::default());
        let names: Vec<String> = complete("co", &entries).into_iter().map(|e| e.name).collect();
        assert_eq!(names, vec!["config", "compact"]);
        let names: Vec<String> = complete("m", &entries).into_iter().map(|e| e.name).collect();
        assert_eq!(&names[..3], &["model", "mcp", "mode"]);
    }

    /// The choices a test offers: levels for `/effort` and nothing for any other command.
    /// @param name - the command
    fn levels(name: &str) -> Vec<CommandEntry> {
        if name != "effort" {
            return Vec::new();
        }
        ["default", "low", "medium", "high", "xhigh", "max"].iter().map(|l| CommandEntry { name: (*l).into(), kind: "level", description: String::new() }).collect()
    }

    #[test]
    fn the_popup_completes_names_then_arguments() {
        let entries = command_entries(&RunContext::default());
        let names = popup("/eff", &entries, &levels);
        assert_eq!((names.prefix.as_str(), names.arguments, names.items[0].name.as_str()), ("/", false, "effort"));
        assert_eq!(names.completed(&names.items[0]), "/effort ");
        let all = popup("/effort ", &entries, &levels);
        assert_eq!(all.items.len(), 6);
        let high = popup("/effort h", &entries, &levels);
        let found: Vec<&str> = high.items.iter().map(|i| i.name.as_str()).collect();
        assert_eq!(found, vec!["high", "xhigh"], "prefix first, then substring");
        assert_eq!(high.typed("/effort h"), "h");
        assert_eq!(high.completed(&high.items[0]), "/effort high");
        assert!(popup("/compact keep", &entries, &levels).items.is_empty(), "no choices for /compact");
        assert!(popup("/effort high now", &entries, &levels).items.is_empty(), "a second word closes it");
        assert!(popup("fix it", &entries, &levels).items.is_empty());
    }
}
