//! `umbra memory`: inspect and manage the memory store outside a session.

use std::path::Path;

use anyhow::{Result, bail};
use serde_json::json;

use super::index_service::index_pending;
use super::note_service::{NewNote, Origin};
use super::recall_service::{SearchFeatures, recall};
use crate::cli::{MemoryAction, MemoryArgs};
use crate::models::memory::{MemoryConfig, RecallLimits, RecallScope};
use crate::repositories::config_repository::{load_config, settle_memory};
use crate::repositories::memory_repository::MemoryStore;

/// Runs one `umbra memory` subcommand and returns the exit code.
/// @param args - the subcommand and its options
pub fn memory_command(args: &MemoryArgs) -> Result<i32> {
    let cwd = match &args.cwd { Some(dir) => dir.clone(), None => std::env::current_dir()? };
    let mut full = load_config(&crate::utils::paths::project_root(&cwd), &args.config)?;
    settle_memory(&mut full);
    let config = full.memory;
    if matches!(args.action, MemoryAction::Status) {
        return super::status_service::print_status(&config, args.json);
    }
    let store = super::open_store(&config)?;
    let project = super::project_of(&cwd);
    match &args.action {
        MemoryAction::Status => Ok(0),
        MemoryAction::Stats => print_stats(&store, &config, args.json),
        MemoryAction::List { all } => list_notes(&store, &project, *all, args.json),
        MemoryAction::Show { id } => show_note(&store, *id),
        MemoryAction::Search { query, all, limit, min_confidence } => search(&store, &config, &project, &query.join(" "), &SearchOptions { all: *all, as_json: args.json, limit: *limit, min_confidence: *min_confidence }),
        MemoryAction::Block { message } => first_block(&config, &cwd, &message.join(" ")),
        MemoryAction::Remember { text, kind, global } => remember(&store, &project, &note_text(text)?, kind, &RememberOptions { global: *global, as_json: args.json }),
        MemoryAction::Forget { what, session } => forget(&store, &what.join(" "), session.as_deref(), args.json),
        MemoryAction::Delete { id } => delete(&store, *id, args.json),
        MemoryAction::Reindex => reindex(&store, &config),
        MemoryAction::Extract { mark_done: true } => mark_done(&store),
        MemoryAction::Extract { .. } => extract(&store, &cwd, &args.config),
        MemoryAction::Export { output } => export(&store, output.as_deref()),
        MemoryAction::Import { file } => import(&store, &project, file),
    }
}

/// Prints the store's path, its counts and its counters.
/// @param store - the memory store
/// @param config - the memory settings
/// @param as_json - print JSON
fn print_stats(store: &MemoryStore, config: &MemoryConfig, as_json: bool) -> Result<i32> {
    if as_json {
        let counts: serde_json::Map<String, serde_json::Value> = store.stats()?.into_iter().map(|(name, value)| (name.replace(' ', "_"), json!(value))).collect();
        let size = std::fs::metadata(store.path()).map(|m| m.len()).unwrap_or(0);
        println!("{}", serde_json::to_string_pretty(&json!({ "store": store.path(), "enabled": config.enabled, "size_bytes": size, "counts": counts }))?);
        return Ok(0);
    }
    println!("store      {}", store.path().display());
    println!("enabled    {}", config.enabled);
    let size = std::fs::metadata(store.path()).map(|m| m.len()).unwrap_or(0);
    println!("file size  {size} bytes");
    let vectors = config.vectors != "off" && store.embedding_works();
    println!("search     {}", if vectors { "keywords and vectors" } else { "keywords only (the embedding model is not installed, or vectors = \"off\")" });
    for (name, value) in store.stats()? {
        println!("{name:<22} {value}");
    }
    Ok(0)
}

/// Lists the notes for this project and the global scope, or every note with `--all`.
/// @param store - the memory store
/// @param project - the current project
/// @param all - every project and every status
/// @param as_json - print JSON
fn list_notes(store: &MemoryStore, project: &str, all: bool, as_json: bool) -> Result<i32> {
    let statuses: &[&str] = if all { &["active", "candidate", "superseded", "retired"] } else { &["active", "candidate"] };
    let projects = if all { Vec::new() } else { vec![project.to_string()] };
    let notes = store.notes(statuses, &projects)?;
    if as_json {
        println!("{}", serde_json::to_string_pretty(&notes)?);
        return Ok(0);
    }
    if notes.is_empty() {
        println!("No notes.");
    }
    for note in notes {
        println!("{:>4}  {}  {:<9} {:<12} {:<7} {}", note.id, note.created_at, note.status, note.kind, note.scope, note.body);
    }
    Ok(0)
}

/// Prints one note with where it came from.
/// @param store - the memory store
/// @param id - the note id
fn show_note(store: &MemoryStore, id: i64) -> Result<i32> {
    let notes = store.notes(&["active", "candidate", "superseded", "retired"], &[])?;
    let Some(note) = notes.into_iter().find(|n| n.id == id) else { bail!("there is no note {id}") };
    println!("{}", serde_json::to_string_pretty(&note)?);
    Ok(0)
}

/// What `umbra memory search` was asked for.
struct SearchOptions {
    all: bool,
    as_json: bool,
    limit: Option<usize>,
    min_confidence: Option<f64>,
}

/// Runs the same search the inject step and the `recall` tool run, and prints what it found.
/// With `--limit` or `--min-confidence` the token budget no longer cuts the list, so a retrieval
/// check can read the whole ranking.
/// @param store - the memory store
/// @param config - the memory settings
/// @param project - the current project
/// @param query - the words
/// @param options - every project, JSON, the item count and the threshold
fn search(store: &MemoryStore, config: &MemoryConfig, project: &str, query: &str, options: &SearchOptions) -> Result<i32> {
    let features = SearchFeatures { vectors: config.vectors != "off" && store.embedding_works(), rerank: config.rerank != "off" && config.vectors != "off" };
    let scope = RecallScope { project: project.to_string(), all_projects: options.all };
    let open = options.limit.is_some() || options.min_confidence.is_some();
    let limits = RecallLimits { max_items: options.limit.unwrap_or(config.max_items.max(8)), budget_tokens: if open { usize::MAX / 4 } else { config.inject_budget_tokens.max(2000) }, min_confidence: options.min_confidence.unwrap_or(config.min_confidence), pinned_rows: Vec::new() };
    let started = std::time::Instant::now();
    let items = recall(store, config, features, query, &scope, &limits)?;
    let ms = started.elapsed().as_millis();
    let as_json = options.as_json;
    if as_json {
        println!("{}", serde_json::to_string_pretty(&json!({ "ms": ms, "vectors": features.vectors, "items": items }))?);
        return Ok(0);
    }
    match super::block_service::render_block(config, &super::block_service::BlockInput { items: &items, pinned: None, project }) {
        Some(block) => println!("{block}"),
        None => println!("Nothing in memory matched."),
    }
    Ok(0)
}

/// The note's text: the words of the command line, or standard input when the only word is `-`. A
/// program that saves a private note uses `-`, because other programs can read a command line.
/// @param words - the words after `remember`
fn note_text(words: &[String]) -> Result<String> {
    if words != ["-"] {
        return Ok(words.join(" "));
    }
    Ok(std::io::read_to_string(std::io::stdin())?)
}

/// What `umbra memory remember` was asked for besides the text and its kind.
struct RememberOptions {
    /// The note applies to every project.
    global: bool,
    as_json: bool,
}

/// Writes a note from the command line, as `/remember` does. Run by a session's agent, the note
/// names that session as its source, so a session forked from before it leaves the note out.
/// @param store - the memory store
/// @param project - the current project
/// @param text - the note
/// @param kind - its kind
/// @param options - the scope and the output format
fn remember(store: &MemoryStore, project: &str, text: &str, kind: &str, options: &RememberOptions) -> Result<i32> {
    let session = crate::services::control_service::outer_session_id().unwrap_or_default();
    let id = super::note_service::remember(store, &NewNote { text, kind, scope: if options.global { "global" } else { "project" }, project, session: &session, origin: Origin::UserCommand, keywords: "" }, false)?;
    if options.as_json { println!("{}", json!({ "id": id })) } else { println!("Saved note {id}.") }
    Ok(0)
}

/// Removes deleted words from the store's files. The rows are already gone, so a failure, as when
/// another process is reading the store, is a warning.
/// @param store - the memory store
fn purge(store: &MemoryStore) {
    if let Err(error) = store.purge_deleted() {
        eprintln!("umbra: the deleted text can stay in the store's log until the next write: {error:#}");
    }
}

/// Deletes one note and its search row.
/// @param store - the memory store
/// @param id - the note id
/// @param as_json - print JSON
fn delete(store: &MemoryStore, id: i64, as_json: bool) -> Result<i32> {
    if !store.delete_note(id)? {
        bail!("there is no note {id}");
    }
    purge(store);
    if as_json { println!("{}", json!({ "deleted": id })) } else { println!("Deleted note {id}.") }
    Ok(0)
}

/// Forgets a fact or a note, or with `--session` one session's windows and the notes whose only
/// source it was.
/// @param store - the memory store
/// @param what - a note id or the words to forget
/// @param session - a session id
/// @param as_json - print JSON
fn forget(store: &MemoryStore, what: &str, session: Option<&str>, as_json: bool) -> Result<i32> {
    if let Some(id) = session {
        let windows = store.delete_session(id)?;
        let notes = store.notes_from_session(id)?;
        for note in &notes {
            store.delete_note(*note)?;
        }
        purge(store);
        if as_json {
            println!("{}", json!({ "session": id, "notes": notes.len(), "windows": windows }));
            return Ok(0);
        }
        println!("Forgot session {id}: {windows} window(s) and {} note(s).", notes.len());
        return Ok(0);
    }
    let dirs = super::saved_session_dirs();
    let done = super::note_service::forget(store, what, &[], &super::note_service::SavedSessions { dirs: &dirs, skip: "" })?;
    if as_json {
        println!("{}", json!({ "notes": done.notes.len(), "windows": done.windows, "files": done.files }));
        return Ok(0);
    }
    println!("Forgot {} note(s) and {} window(s) of history.{}", done.notes.len(), done.windows, super::files_note(done.files));
    Ok(0)
}

/// Indexes every saved session whose journal has grown since it was last indexed.
/// @param store - the memory store
/// @param config - the memory settings
fn reindex(store: &MemoryStore, config: &MemoryConfig) -> Result<i32> {
    if config.notes_only {
        println!("Indexed nothing: sessions.save is false, so memory holds notes only.");
        return Ok(0);
    }
    let vectors = config.vectors != "off" && store.embedding_works();
    let outcome = index_pending(store, config, vectors, "")?;
    store.compact()?;
    println!("Indexed {} session(s), {} window(s){}.", outcome.sessions, outcome.windows, if vectors { " with vectors" } else { "" });
    Ok(0)
}

/// Prints the block the first message of a new session would get for this message, with the
/// pinned notes, the note places and the matching history, as a session builds it.
/// @param config - the memory settings
/// @param cwd - the working folder, which decides the project
/// @param message - the message
fn first_block(config: &MemoryConfig, cwd: &Path, message: &str) -> Result<i32> {
    let config = MemoryConfig { enabled: true, ..config.clone() };
    let mut session = super::session::MemorySession::open(&config, cwd, "memory-block")?;
    match session.block_for(message, &|_| false) {
        Some(block) => println!("{block}"),
        None => println!("No memory block for this message."),
    }
    Ok(0)
}

/// Marks every indexed session's notes pass as done without running it.
/// @param store - the memory store
fn mark_done(store: &MemoryStore) -> Result<i32> {
    let pending = store.sessions_to_extract()?;
    for (session, _) in &pending {
        store.mark_extracted(&session.id, &super::today())?;
    }
    println!("Marked {} session(s) done.", pending.len());
    Ok(0)
}

/// Runs the notes pass over the sessions that have not had one, with the configured model.
/// @param store - the memory store
/// @param cwd - the working folder, for the config
/// @param extra - more config files
fn extract(store: &MemoryStore, cwd: &Path, extra: &[std::path::PathBuf]) -> Result<i32> {
    let full = load_config(&crate::utils::paths::project_root(cwd), extra)?;
    let mut provider = crate::services::providers::create_provider(&full, &full.model)?;
    provider.set_reply_kind(crate::services::providers::ReplyKind::Summary);
    let vectors = full.memory.vectors != "off" && store.embedding_works();
    let pending = super::extract_service::extract_pending(provider.as_mut(), store, vectors, "", full.memory.rule_check, usize::MAX)?;
    let (sessions, notes) = (pending.sessions, pending.notes);
    let (checked, rules) = if full.memory.rule_check { super::rule_check_service::check_pending(provider.as_mut(), store, vectors, usize::MAX)? } else { (0, 0) };
    if notes > 0 || checked > 0 {
        store.compact()?;
    }
    println!("Read {sessions} session(s) and stored {notes} candidate note(s).");
    if full.memory.rule_check {
        println!("Checked {checked} pinnable note(s): {rules} standing rule(s), {} made project facts.", checked - rules);
    }
    if let Some(error) = &pending.error {
        println!("Stopped early. The notes pass for {error}. That session and the ones after it are still waiting.");
        return Ok(1);
    }
    Ok(0)
}

/// Writes the notes as Markdown, one section per kind, and the sessions as a list, for a person
/// to read. The notes are also written as JSON lines that `umbra memory import` reads.
/// @param store - the memory store
/// @param output - the file, or standard output
fn export(store: &MemoryStore, output: Option<&Path>) -> Result<i32> {
    let notes = store.notes(&["active", "candidate"], &[])?;
    let mut text = String::from("# Umbra memory\n");
    for kind in crate::models::memory::NOTE_KINDS {
        let of_kind: Vec<_> = notes.iter().filter(|n| n.kind == kind).collect();
        if of_kind.is_empty() {
            continue;
        }
        text.push_str(&format!("\n## {kind}\n\n"));
        for note in of_kind {
            text.push_str(&format!("- {} ({}, {}): {}\n", note.created_at, note.scope, note.status, note.body));
        }
    }
    text.push_str("\n## sessions\n\n");
    for session in store.sessions()? {
        text.push_str(&format!("- {} {} \"{}\" ({})\n", session.started_at, session.id, session.title, session.project));
    }
    text.push_str("\n<!-- notes as JSON lines, for umbra memory import -->\n");
    for note in &notes {
        text.push_str(&format!("<!-- {} -->\n", json!({ "kind": note.kind, "scope": note.scope, "text": note.body })));
    }
    match output {
        Some(path) => std::fs::write(path, text)?,
        None => print!("{text}"),
    }
    Ok(0)
}

/// Reads notes from a file `umbra memory export` wrote and stores them as notes of this project.
/// @param store - the memory store
/// @param project - the current project
/// @param file - the exported file
fn import(store: &MemoryStore, project: &str, file: &Path) -> Result<i32> {
    let text = std::fs::read_to_string(file)?;
    let mut count = 0;
    for line in text.lines().filter_map(|l| l.trim().strip_prefix("<!-- ").and_then(|l| l.strip_suffix(" -->"))) {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        let (Some(kind), Some(note)) = (value["kind"].as_str(), value["text"].as_str()) else { continue };
        let scope = value["scope"].as_str().unwrap_or("project");
        super::note_service::remember(store, &NewNote { text: note, kind, scope, project, session: "", origin: Origin::UserCommand, keywords: "" }, false)?;
        count += 1;
    }
    println!("Imported {count} note(s).");
    Ok(0)
}
