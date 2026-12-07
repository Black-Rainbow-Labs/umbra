//! The text hooks add for the model: a denied call's result, feedback after a call, and the
//! message that keeps a turn open. Text from several hooks is joined in configuration order, each
//! under its hook's name, and cut to `output_limit_chars` with the head and the tail kept; the
//! full text is saved in the session folder and the cut text names that file.

use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::services::prompt_service::render;

/// The template for a call a hook denied.
pub const DENIED_TEMPLATE: &str = include_str!("../../templates/hook_denied.jinja");
/// The template for hook text appended to a tool result.
pub const FEEDBACK_TEMPLATE: &str = include_str!("../../templates/hook_feedback.jinja");
/// The template for the message a stop hook block sends.
pub const STOP_TEMPLATE: &str = include_str!("../../templates/hook_stop.jinja");

/// One hook's text for the model.
#[derive(Debug, Clone)]
pub struct HookText {
    pub name: String,
    pub exit_code: Option<i32>,
    pub text: String,
}

/// Renders the result of a denied call.
/// @param name - the hook that denied it
/// @param reason - its reason
/// @param others - true when the reply had other calls
pub fn denied_text(name: &str, reason: &str, others: bool) -> String {
    render(DENIED_TEMPLATE, &json!({ "name": name, "reason": reason, "others": others })).unwrap_or_else(|_| format!("This call was not run. The hook \"{name}\" denied it. Reason: {reason}"))
}

/// Renders hook texts with a template, then cuts the result to the limit.
/// @param template - `FEEDBACK_TEMPLATE` or `STOP_TEMPLATE`
/// @param items - the hooks' texts, in configuration order
/// @param limit - the most characters kept
/// @param spill - where the full text goes when it is cut
pub fn joined_text(template: &str, items: &[HookText], limit: usize, spill: &Spill) -> String {
    let values: Vec<Value> = items.iter().map(|i| json!({ "name": i.name, "exit_code": i.exit_code, "text": i.text.trim_end() })).collect();
    let text = render(template, &json!({ "items": values })).unwrap_or_else(|_| items.iter().map(|i| format!("[{}]\n{}", i.name, i.text)).collect::<Vec<_>>().join("\n\n"));
    cut_text(&text, limit, spill)
}

/// Where cut hook text is saved whole: the session folder and a counter for file names.
#[derive(Debug, Clone)]
pub struct Spill {
    pub dir: PathBuf,
    pub number: u32,
}

/// Cuts text over `limit` characters, keeping the head and the tail, and saves the whole text in
/// the session folder. The cut text names the file.
/// @param text - the text
/// @param limit - the most characters kept
/// @param spill - the session folder and file number
pub fn cut_text(text: &str, limit: usize, spill: &Spill) -> String {
    let count = text.chars().count();
    if count <= limit {
        return text.to_string();
    }
    let file = save_whole(text, &spill.dir, spill.number);
    let note = match file {
        Some(file) => format!("\n[{} characters of hook output were left out here. The whole output is in this file:]\n{}\n", count - limit, file.display()),
        None => format!("\n[{} characters of hook output were left out here, and the whole output could not be saved.]\n", count - limit),
    };
    let half = limit / 2;
    let head: String = text.chars().take(half).collect();
    let tail: String = text.chars().skip(count - (limit - half)).collect();
    format!("{head}{note}{tail}")
}

/// Saves hook text whole and returns the file, or None when it cannot be written.
/// @param text - the text
/// @param dir - the session folder
/// @param number - the file number
fn save_whole(text: &str, dir: &Path, number: u32) -> Option<PathBuf> {
    let path = dir.join(format!("hook-output-{number}.txt"));
    std::fs::create_dir_all(dir).ok()?;
    std::fs::write(&path, text).ok()?;
    Some(path)
}

/// The line sent instead of feedback that is the same as the hook's previous feedback in this
/// turn.
/// @param name - the hook
pub fn unchanged_text(name: &str) -> String {
    format!("The hook \"{name}\" printed the same output as the last time it ran.")
}
