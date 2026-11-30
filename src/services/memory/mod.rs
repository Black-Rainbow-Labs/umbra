//! Memory between sessions. The index service stores the raw windows of each session, the recall
//! service searches them, the block service writes what it found into the user's message, the
//! note service keeps short notes, and the extract service writes candidate notes with one model
//! call. `session` ties them to one running session.

pub mod block_service;
pub mod cli_service;
pub mod extract_service;
pub mod index_service;
pub mod note_service;
pub mod recall_service;
pub mod rule_check_service;
pub mod secret_filter;
pub mod session;

use std::path::{Path, PathBuf};

use crate::models::memory::MemoryConfig;
use crate::repositories::memory_repository::MemoryStore;

/// The store file a config names: `[memory] store`, or `~/.umbra/memory/memory.rdb`.
/// @param config - the memory settings
pub fn store_path(config: &MemoryConfig) -> PathBuf {
    if config.store.trim().is_empty() {
        crate::utils::paths::umbra_home().join("memory").join("memory.rdb")
    } else {
        crate::utils::paths::expand_tilde(config.store.trim())
    }
}

/// Opens the store, or returns the reason it could not be opened.
/// @param config - the memory settings
pub fn open_store(config: &MemoryConfig) -> anyhow::Result<MemoryStore> {
    let table = crate::repositories::memory_repository::TableOptions { fusion: config.fusion.clone(), vector_weight: config.vector_weight, rerank_depth: config.rerank_depth, vectors: config.vectors != "off" };
    MemoryStore::open_with(&store_path(config), &table)
}

/// The project a folder belongs to: the canonical path of its git root, or of the folder itself,
/// with forward slashes so the same folder has one name on every platform.
/// @param cwd - the working folder
pub fn project_of(cwd: &Path) -> String {
    let root = crate::utils::paths::project_root(cwd);
    let canonical = std::fs::canonicalize(&root).unwrap_or(root);
    let text = canonical.to_string_lossy().replace('\\', "/");
    text.strip_prefix("//?/").unwrap_or(&text).to_string()
}

/// The day a Unix time falls on, `YYYY-MM-DD`. `UMBRA_MEMORY_NOW` (Unix seconds) replaces the
/// clock, which the tests and the eval use to give history a fixed age.
pub fn now_seconds() -> f64 {
    std::env::var("UMBRA_MEMORY_NOW").ok().and_then(|v| v.parse().ok()).unwrap_or_else(crate::services::agent_service::now_seconds)
}

/// Today's date, `YYYY-MM-DD`.
pub fn today() -> String {
    crate::utils::dates::day_string(now_seconds())
}

/// The folders that hold saved sessions: the session index files and the trajectories with their
/// journals.
pub fn saved_session_dirs() -> Vec<PathBuf> {
    vec![crate::repositories::session_repository::sessions_dir(), crate::utils::paths::umbra_home().join("trajectories")]
}

/// The sentence a forget adds when it removed the fact from saved session files, or nothing.
/// @param files - how many files changed
pub fn files_note(files: usize) -> String {
    if files == 0 { String::new() } else { format!(" Removed it from {files} saved session file(s).") }
}
