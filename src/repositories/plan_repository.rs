//! The plan file: the saved plan of a session in plan mode, kept beside the session file so a
//! person can read it and edit it.

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

/// The plan file of a session: the session file's name with `.plan.md` in place of its extension.
/// @param trajectory - the session file
pub fn plan_path(trajectory: &Path) -> PathBuf {
    trajectory.with_extension("plan.md")
}

/// Writes the plan file, creating its folder.
/// @param path - the plan file
/// @param text - the plan
pub fn write_plan(path: &Path, text: &str) -> Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent).with_context(|| format!("creating {}", parent.display()))?;
    }
    write_text(path, text)
}

/// Reads the plan file, or None when it is missing.
/// @param path - the plan file
pub fn read_plan(path: &Path) -> Option<String> {
    std::fs::read_to_string(path).ok()
}

/// Writes the plan text with one newline at the end.
/// @param path - the plan file
/// @param text - the plan
fn write_text(path: &Path, text: &str) -> Result<()> {
    std::fs::write(path, format!("{}\n", text.trim_end())).with_context(|| format!("writing {}", path.display()))
}
