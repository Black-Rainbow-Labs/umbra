//! `umbra memory status`: whether memory can be used now, and why not. It never creates a store, so
//! a program can ask before the first note is saved.

use std::path::PathBuf;

use anyhow::Result;
use serde::Serialize;

use crate::models::memory::MemoryConfig;
use crate::repositories::memory_repository::{embedding_model_works, file_is_encrypted};

/// What `umbra memory status` reports.
#[derive(Debug, Serialize)]
struct MemoryStatus {
    /// Memory is on in the config.
    enabled: bool,
    /// The store opens, or can be created when it does not exist yet.
    available: bool,
    /// Why the store is not available.
    reason: Option<String>,
    store: PathBuf,
    /// The store file exists.
    exists: bool,
    size_bytes: u64,
    /// The store file is encrypted, or will be when it is created.
    encrypted: bool,
    require_key: bool,
    /// Memory keeps notes and no session text, because sessions are not saved.
    notes_only: bool,
    /// `keywords` or `keywords_and_vectors`.
    search: &'static str,
    /// Why the search uses keywords only.
    search_reason: Option<&'static str>,
    /// Active and candidate notes in every project, or None when the store was not opened.
    notes: Option<usize>,
}

/// How a search runs: with vectors or with keywords only, and why.
/// @param config - the memory settings
/// @param vector_table - whether the store has a vector column, or None when there is no store yet
fn search_mode(config: &MemoryConfig, vector_table: Option<bool>) -> (&'static str, Option<&'static str>) {
    let reason = if config.vectors == "off" {
        "memory.vectors is off"
    } else if vector_table == Some(false) {
        "the store was created without vectors"
    } else if !embedding_model_works() {
        "the embedding model is not installed or does not load"
    } else {
        return ("keywords_and_vectors", None);
    };
    ("keywords", Some(reason))
}

/// Looks at the key, the store file and the embedding model, opening the store only when it exists.
/// @param config - the memory settings
fn status(config: &MemoryConfig) -> MemoryStatus {
    let store = super::store_path(config);
    let size = std::fs::metadata(&store).map(|m| m.len()).ok();
    let key = super::key_service::store_key(config);
    let encrypted = if size.is_some() { file_is_encrypted(&store) } else { matches!(key, Ok(Some(_))) };
    let opened = match (&key, size) {
        (Err(error), _) => Err(format!("{error:#}")),
        (Ok(_), None) => Ok(None),
        (Ok(_), Some(_)) => super::open_store(config).and_then(|s| Ok(Some((s.has_vector_column(), s.notes(&["active", "candidate"], &[])?.len())))).map_err(|e| format!("{e:#}")),
    };
    let found = opened.as_ref().ok().copied().flatten();
    let (search, search_reason) = search_mode(config, found.map(|(vectors, _)| vectors));
    MemoryStatus { enabled: config.enabled, available: opened.is_ok(), reason: opened.err(), store, exists: size.is_some(), size_bytes: size.unwrap_or(0), encrypted, require_key: config.require_key, notes_only: config.notes_only, search, search_reason, notes: found.map(|(_, notes)| notes) }
}

/// Prints the status and returns exit code 0, also when the store is not available.
/// @param config - the memory settings
/// @param as_json - print JSON
pub fn print_status(config: &MemoryConfig, as_json: bool) -> Result<i32> {
    let status = status(config);
    if as_json {
        println!("{}", serde_json::to_string_pretty(&status)?);
        return Ok(0);
    }
    println!("store      {}{}", status.store.display(), if status.exists { "" } else { " (not created yet)" });
    println!("enabled    {}", status.enabled);
    println!("available  {}", status.reason.as_ref().map(|why| format!("no: {why}")).unwrap_or_else(|| "yes".into()));
    println!("encrypted  {}", if status.encrypted { "yes" } else { "no" });
    println!("search     {}", status.search_reason.map(|why| format!("keywords only ({why})")).unwrap_or_else(|| "keywords and vectors".into()));
    if let Some(notes) = status.notes {
        println!("notes      {notes}");
    }
    Ok(0)
}
