//! The choices the command popup offers for a built in command's argument, read from the session's
//! live state: the effort levels and the models of the config in use, the modes, and this folder's
//! saved sessions. `command_service::popup` matches them against what was typed.

use super::live::{self, CommandEntry};
use crate::models::effort::{describe, DEFAULT};
use crate::services::providers::effort::profile_for_spec;
use crate::services::providers::{offered_models, resolve_model};

/// The most saved sessions `/resume` offers.
const SESSIONS: usize = 50;

/// The choices for a command's argument, or none for a command whose argument is free text.
/// @param name - the command, without the `/`
pub fn argument_choices(name: &str) -> Vec<CommandEntry> {
    match name {
        "effort" => effort_choices(),
        "model" => model_choices(),
        "mode" => mode_choices(),
        "resume" => session_choices(),
        _ => Vec::new(),
    }
}

/// `default`, then the levels the model in use takes, each with what it sends. The kind is
/// `current` for the session's setting, `default` for the model's own default level, and `level`
/// otherwise.
pub fn effort_choices() -> Vec<CommandEntry> {
    let Some(config) = live::config() else { return Vec::new() };
    let current = live::header().map(|h| h.model).unwrap_or_else(|| config.model.clone());
    let Some((profile, model)) = profile_for_spec(&config, &current) else { return Vec::new() };
    let setting = if config.effort.is_empty() { DEFAULT } else { config.effort.as_str() };
    let guess = if profile.known { String::new() } else { format!(" (a guess: Umbra does not know {model})") };
    let mut choices = vec![CommandEntry { name: DEFAULT.into(), kind: kind_of(DEFAULT, setting, None), description: describe(profile.wire, DEFAULT) }];
    for level in profile.levels {
        choices.push(CommandEntry { name: (*level).into(), kind: kind_of(level, setting, profile.default), description: format!("{}{guess}", describe(profile.wire, level)) });
    }
    choices
}

/// The kind word a level's row shows.
/// @param level - the row's level
/// @param setting - the session's setting
/// @param default - the model's own default level
fn kind_of(level: &str, setting: &str, default: Option<&str>) -> &'static str {
    if level == setting {
        "current"
    } else if Some(level) == default {
        "default"
    } else {
        "level"
    }
}

/// The models the pickers offer: the named models by name, then every `provider/model` the config
/// offers. The one in use is marked `current`.
fn model_choices() -> Vec<CommandEntry> {
    let Some(config) = live::config() else { return Vec::new() };
    let current = resolve_model(&config, &live::header().map(|h| h.model).unwrap_or_default());
    let mut choices: Vec<CommandEntry> = config.models.named.iter().filter(|(_, named)| named.problem().is_none()).map(|(name, named)| CommandEntry { name: name.clone(), kind: if named.spec() == current { "current" } else { "named" }, description: if named.label.is_empty() { named.spec() } else { format!("{} · {}", named.label, named.spec()) } }).collect();
    for spec in offered_models(&config) {
        if !choices.iter().any(|c| c.name == spec || c.description.ends_with(&spec)) {
            choices.push(CommandEntry { name: spec.clone(), kind: if spec == current { "current" } else { "model" }, description: String::new() });
        }
    }
    choices
}

/// The four modes with what each does.
fn mode_choices() -> Vec<CommandEntry> {
    let current = live::header().map(|h| h.mode).unwrap_or_default();
    [("confirm", "ask before each command"), ("yolo", "run commands without asking"), ("human", "you type the commands"), ("refuse", "refuse every command without asking")].into_iter().map(|(name, what)| CommandEntry { name: name.into(), kind: if current == name { "current" } else { "mode" }, description: what.into() }).collect()
}

/// This folder's saved sessions, newest first, without the one on screen: the id, then the title.
fn session_choices() -> Vec<CommandEntry> {
    let folder = live::header().map(|h| h.cwd).unwrap_or_default();
    let on_screen = live::session();
    crate::services::session_service::listed_sessions(&folder, false).into_iter().filter(|s| s.id != on_screen).take(SESSIONS).map(|s| {
        let title = crate::services::session_title_service::display_title(&s);
        CommandEntry { name: s.id.clone(), kind: "session", description: format!("{} · {title}", crate::services::session_service::time_ago(s.updated_at)) }
    }).collect()
}
