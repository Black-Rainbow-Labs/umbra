//! The index service: reads a session's journal and stores its text as search windows. It needs
//! no model call. It runs when a session ends, when a session starts (for sessions that ended
//! without being indexed), and before a summary compaction.

use std::collections::HashSet;
use std::path::Path;

use anyhow::Result;
use serde_json::Value;

use super::secret_filter::redact;
use crate::models::memory::{MemoryConfig, StoredSession, Window};
use crate::models::message::{Message, Role};
use crate::repositories::journal_repository::appended_messages;
use crate::repositories::memory_repository::MemoryStore;
use crate::utils::tokens::estimate_text_tokens as estimate_tokens;

/// How much one index pass stored.
#[derive(Debug, Default, Clone, Copy, PartialEq)]
pub struct IndexOutcome {
    pub sessions: usize,
    pub windows: usize,
}

/// Stores the part of a session's journal the store has not read yet.
/// @param store - the memory store
/// @param config - the memory settings
/// @param vectors - true to store a vector with each window
/// @param session - the session's id, project, start and title
/// @param journal - the session's journal file
pub fn index_journal(store: &MemoryStore, config: &MemoryConfig, vectors: bool, session: &StoredSession, journal: &Path) -> Result<usize> {
    let from = store.session(&session.id)?.map(|s| s.indexed_through).unwrap_or(0);
    let titled = StoredSession { title: redact(&session.title), ..session.clone() };
    store.upsert_session(&titled, &journal.to_string_lossy())?;
    let (messages, whole) = appended_messages(journal, 0)?;
    if whole <= from {
        return Ok(0);
    }
    let mut seen: HashSet<u64> = HashSet::new();
    let mut fresh: Vec<(u64, Message)> = Vec::new();
    for (offset, message) in messages {
        let key = message_key(&message);
        if offset <= from {
            seen.insert(key);
        } else if seen.insert(key) {
            fresh.push((offset, message));
        }
    }
    let forgotten = store.forgotten()?;
    let mut windows = windows_from_messages(config, &fresh);
    windows.retain(|w| !super::note_service::is_forgotten(&w.body, &forgotten));
    let day = session_day(session);
    store.insert_windows(&session.id, &session.project, &day, &windows, vectors)?;
    store.set_indexed_through(&session.id, whole)?;
    Ok(windows.len())
}

/// Indexes every saved session whose journal has grown since it was last indexed, leaving out
/// the session that is running now and every session that another session's agent started,
/// whose messages were written by a model.
/// @param store - the memory store
/// @param config - the memory settings
/// @param vectors - true to store vectors
/// @param skip_id - the running session's id
pub fn index_pending(store: &MemoryStore, config: &MemoryConfig, vectors: bool, skip_id: &str) -> Result<IndexOutcome> {
    let mut outcome = IndexOutcome::default();
    for entry in crate::repositories::session_repository::list_sessions() {
        if entry.id == skip_id || entry.journal.is_empty() || !entry.started_inside.is_empty() {
            continue;
        }
        let journal = Path::new(&entry.journal);
        let Ok(meta) = std::fs::metadata(journal) else { continue };
        if store.session(&entry.id)?.is_some_and(|s| s.indexed_through >= meta.len()) {
            continue;
        }
        let session = StoredSession { id: entry.id.clone(), project: super::project_of(Path::new(&entry.cwd)), started_at: crate::utils::dates::day_string(entry.started_at), title: entry.title.clone(), indexed_through: 0 };
        let stored = index_journal(store, config, vectors, &session, journal)?;
        outcome.sessions += 1;
        outcome.windows += stored;
    }
    Ok(outcome)
}

/// The phrases with which a person says a rule holds for every project, not only this one.
const GLOBAL_PHRASES: &[&str] = &["all my projects", "all of my projects", "every project", "each of my projects", "across all my", "across my projects", "in everything i build", "everything i write", "every repository i", "every repo i", "all my repositories", "all my repos", "wherever i work", "in any project"];

/// True when a person's message states a rule for every project.
/// @param text - the message
fn states_global_rule(text: &str) -> bool {
    let lower = text.to_lowercase();
    GLOBAL_PHRASES.iter().any(|p| lower.contains(p))
}

/// The day a session's windows are filed under: the day it started.
/// @param session - the session
fn session_day(session: &StoredSession) -> String {
    if session.started_at.len() >= 10 { session.started_at[..10].to_string() } else { super::today() }
}

/// A key for a message's text, so a message that a compaction wrote again is stored once.
/// @param message - the message
fn message_key(message: &Message) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    format!("{:?}", message.role).hash(&mut hasher);
    message.content.hash(&mut hasher);
    for call in &message.tool_calls {
        call.arguments.to_string().hash(&mut hasher);
    }
    hasher.finish()
}

/// Turns messages into windows by the `unit` setting.
/// @param config - the memory settings
/// @param messages - the messages with their journal offsets
pub fn windows_from_messages(config: &MemoryConfig, messages: &[(u64, Message)]) -> Vec<Window> {
    let mut pieces: Vec<Window> = messages.iter().filter_map(|(offset, m)| message_piece(config, *offset, m)).collect();
    if config.global_hints {
        let global: Vec<Window> = pieces.iter().filter(|w| w.role == "user" && states_global_rule(&w.body)).map(|w| Window { global: true, ..w.clone() }).collect();
        pieces.extend(global);
    }
    if config.unit == "tokens" {
        return token_windows(&pieces, config.window_tokens.max(32));
    }
    pieces.into_iter().flat_map(|piece| split_window(piece, config.window_tokens.max(32))).filter(|w| !w.body.trim().is_empty()).collect()
}

/// The text one message adds to memory, with its role, or None for a message memory skips: the
/// system prompt, exit markers, and compaction summaries unless `index_summaries` is on.
/// @param config - the memory settings
/// @param offset - the journal offset of the message
/// @param message - the message
fn message_piece(config: &MemoryConfig, offset: u64, message: &Message) -> Option<Window> {
    let summary = message.extra.get("compaction_summary").and_then(Value::as_bool).unwrap_or(false);
    let (role, body) = match message.role {
        Role::System | Role::Exit => return None,
        Role::User if summary => if config.index_summaries { ("summary", message.content.clone()) } else { return None },
        Role::User => user_piece(config, message)?,
        Role::Assistant => ("assistant", assistant_text(message)),
        Role::Tool => ("tool", tool_text(&config.index_tool_results, &message.content)?),
    };
    let body = redact(body.trim());
    (!body.is_empty()).then(|| Window { body: format!("{role}: {body}"), role: role.into(), seq_from: offset, seq_to: offset, global: false })
}

/// The text of a user message: the person's own words (`extra.user_text`), the line they typed
/// while the agent worked, or, for a message the harness wrote (a command output in text mode,
/// a notice), a tool record.
/// @param config - the memory settings
/// @param message - the user message
fn user_piece(config: &MemoryConfig, message: &Message) -> Option<(&'static str, String)> {
    if let Some(typed) = message.extra.get("user_text").and_then(Value::as_str) {
        return Some(("user", super::block_service::strip_block(typed)));
    }
    if message.extra.get("interrupt_type").and_then(Value::as_str) == Some("UserMessage") {
        let text = message.content.strip_prefix("The user sent this message while you were working: ").unwrap_or(&message.content);
        return Some(("user", super::block_service::strip_block(text)));
    }
    tool_text(&config.index_tool_results, &super::block_service::strip_block(&message.content)).map(|t| ("tool", t))
}

/// An assistant reply: its text, then each tool call as the command it ran.
/// @param message - the assistant message
fn assistant_text(message: &Message) -> String {
    let mut text = message.content.trim().to_string();
    for call in &message.tool_calls {
        let line = match call.arguments.get("command").and_then(Value::as_str) {
            Some(command) => format!("$ {command}"),
            None => match call.arguments.get("path").and_then(Value::as_str) {
                Some(path) => format!("{} {path}", call.name),
                None => format!("{} {}", call.name, truncate(&call.arguments.to_string(), 300)),
            },
        };
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&line);
    }
    text
}

/// A tool result as `index_tool_results` says to keep it: not at all, its first and last 600
/// characters, or whole.
/// @param setting - `none`, `head_tail_600` or `whole`
/// @param content - the result text
fn tool_text(setting: &str, content: &str) -> Option<String> {
    match setting {
        "none" => None,
        "whole" => Some(content.to_string()),
        _ => {
            let chars: Vec<char> = content.chars().collect();
            if chars.len() <= 1200 {
                return Some(content.to_string());
            }
            let head: String = chars[..600].iter().collect();
            let tail: String = chars[chars.len() - 600..].iter().collect();
            Some(format!("{head}\n[...]\n{tail}"))
        }
    }
}

/// Splits one window into windows of at most `limit` tokens, at line ends where it can.
/// @param window - the window
/// @param limit - the most tokens in one window
fn split_window(window: Window, limit: usize) -> Vec<Window> {
    if estimate_tokens(&window.body) <= limit as u64 {
        return vec![window];
    }
    let max_chars = limit * 4;
    let mut out = Vec::new();
    let mut current = String::new();
    for line in window.body.lines() {
        for part in chunk_chars(line, max_chars) {
            if !current.is_empty() && current.len() + part.len() + 1 > max_chars {
                out.push(Window { body: std::mem::take(&mut current), ..window.clone() });
            }
            if !current.is_empty() {
                current.push('\n');
            }
            current.push_str(&part);
        }
    }
    if !current.trim().is_empty() {
        out.push(Window { body: current, ..window });
    }
    out
}

/// Joins the pieces in order and cuts them into windows of `limit` tokens with an overlap of
/// one eighth, the way the RAG baseline in arXiv 2610.30755 cuts a conversation. Tool results and
/// the global copies stay windows of their own, so a window of the person's words never holds
/// tool text and a global copy keeps its scope.
/// @param pieces - the message pieces
/// @param limit - the window size in tokens
fn token_windows(pieces: &[Window], limit: usize) -> Vec<Window> {
    let mut out = Vec::new();
    let mut run: Vec<&Window> = Vec::new();
    let flush = |run: &mut Vec<&Window>, out: &mut Vec<Window>| {
        if run.is_empty() {
            return;
        }
        let text: String = run.iter().map(|w| w.body.as_str()).collect::<Vec<_>>().join("\n");
        let (from, to) = (run[0].seq_from, run[run.len() - 1].seq_to);
        out.extend(overlapping(&text, limit * 4, limit / 2).into_iter().map(|body| Window { body, role: "user".into(), seq_from: from, seq_to: to, global: false }));
        run.clear();
    };
    for piece in pieces {
        if piece.role == "tool" || piece.global {
            flush(&mut run, &mut out);
            out.extend(split_window(piece.clone(), limit));
        } else {
            run.push(piece);
        }
    }
    flush(&mut run, &mut out);
    for window in out.iter_mut().filter(|w| w.body.starts_with("assistant:") && w.role == "user") {
        window.role = "assistant".into();
    }
    out
}

/// Cuts text into pieces of `size` characters that overlap by `overlap` characters.
/// @param text - the text
/// @param size - the piece size
/// @param overlap - the overlap
fn overlapping(text: &str, size: usize, overlap: usize) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let step = size.saturating_sub(overlap).max(1);
    let mut out = Vec::new();
    let mut start = 0;
    while start < chars.len() {
        let end = (start + size).min(chars.len());
        out.push(chars[start..end].iter().collect());
        if end == chars.len() {
            break;
        }
        start += step;
    }
    out
}

/// Cuts one line into parts of at most `max` characters.
/// @param line - the line
/// @param max - the most characters in one part
fn chunk_chars(line: &str, max: usize) -> Vec<String> {
    let chars: Vec<char> = line.chars().collect();
    if chars.len() <= max {
        return vec![line.to_string()];
    }
    chars.chunks(max).map(|c| c.iter().collect()).collect()
}

/// Shortens text to `max` characters.
/// @param text - the text
/// @param max - the most characters
fn truncate(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn user_words_replies_with_commands_and_cut_tool_results_become_windows() {
        let config = MemoryConfig::default();
        let user = Message::user("rendered template with the task").with_extra(json!({ "user_text": "money is integer cents here" }));
        let mut reply = Message::new(Role::Assistant, "I will check.");
        reply.tool_calls.push(crate::models::message::ToolCall { id: "1".into(), name: "bash".into(), arguments: json!({ "command": "ls src" }) });
        let result = Message::tool("1", "x".repeat(3000));
        let windows = windows_from_messages(&config, &[(10, user), (20, reply), (30, result)]);
        assert_eq!(windows[0].body, "user: money is integer cents here");
        assert_eq!(windows[1].body, "assistant: I will check.\n$ ls src");
        assert_eq!(windows[1].role, "assistant");
        assert!(windows.iter().filter(|w| w.role == "tool").all(|w| w.body.contains("[...]")));
        let none = MemoryConfig { index_tool_results: "none".into(), ..MemoryConfig::default() };
        assert!(windows_from_messages(&none, &[(30, Message::tool("1", "out"))]).is_empty());
    }
}
