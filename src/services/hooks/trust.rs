//! Approval of project hooks. Hooks from the person's own config file, from a `-c` file and from
//! the command line are trusted. Hooks from `<project>/.umbra/config.toml` run only when the
//! SHA-256 of their definitions matches the hash recorded in `~/.umbra/trusted-hooks.json` for
//! that project. Any change to them changes the hash, so they need approval again.

use std::path::Path;

use serde_json::json;
use sha2::{Digest, Sha256};

use crate::models::hook::HookSpec;
use crate::repositories::hook_repository::{read_trusted, write_trusted};

/// How project hooks with no matching approval are handled in this run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrustMode {
    /// A person is at the terminal: ask once.
    Ask,
    /// Nobody to ask (`-t`, ACP): skip them and say how to approve them.
    Skip,
    /// `--trust-project-hooks`: run them for this run without recording approval.
    TrustThisRun,
}

/// The hash of a project's hook definitions, in a canonical form: every field that changes what
/// runs or when, in configuration order.
/// @param hooks - the project's hooks
pub fn project_hash(hooks: &[&HookSpec]) -> String {
    let canonical: Vec<_> = hooks.iter().map(|h| json!([h.event.key(), h.name, h.tool, h.command, h.paths, h.run, h.timeout, h.on_error, h.background, h.persistent, h.when_changed])).collect();
    let text = serde_json::to_string(&canonical).unwrap_or_default();
    Sha256::digest(text.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// The key a project is recorded under: its folder, canonical where possible.
/// @param project_root - the project folder
pub fn project_key(project_root: &Path) -> String {
    let path = std::fs::canonicalize(project_root).unwrap_or_else(|_| project_root.to_path_buf());
    path.to_string_lossy().trim_start_matches(r"\\?\").replace('\\', "/")
}

/// True when the project's current hooks are the ones the person approved.
/// @param project_root - the project folder
/// @param hooks - the project's hooks
pub fn is_approved(project_root: &Path, hooks: &[&HookSpec]) -> bool {
    hooks.is_empty() || read_trusted().get(&project_key(project_root)) == Some(&project_hash(hooks))
}

/// Records approval of the project's current hooks.
/// @param project_root - the project folder
/// @param hooks - the project's hooks
pub fn approve(project_root: &Path, hooks: &[&HookSpec]) -> std::io::Result<()> {
    write_trusted(&project_key(project_root), &project_hash(hooks))
}

/// Describes hooks for a person deciding whether to approve them: one line each with the event,
/// the name, the matcher and the command.
/// @param hooks - the hooks
pub fn describe(hooks: &[&HookSpec]) -> String {
    hooks.iter().map(|h| format!("  {} \"{}\"{}: {}", h.event.key(), h.name, matcher_text(h), run_text(&h.run))).collect::<Vec<_>>().join("\n")
}

/// The matcher of a hook as text, empty when it has none.
/// @param hook - the hook
pub fn matcher_text(hook: &HookSpec) -> String {
    let mut parts = Vec::new();
    if let Some(tool) = &hook.tool {
        parts.push(format!("tool {tool}"));
    }
    if let Some(command) = &hook.command {
        parts.push(format!("command /{command}/"));
    }
    if !hook.paths.is_empty() {
        parts.push(format!("paths {}", hook.paths.join(", ")));
    }
    if parts.is_empty() { String::new() } else { format!(" [{}]", parts.join("; ")) }
}

/// A hook's `run` as one line of text.
/// @param run - the run setting
pub fn run_text(run: &crate::models::hook::HookRun) -> String {
    match run {
        crate::models::hook::HookRun::Args(args) => args.join(" "),
        crate::models::hook::HookRun::Shell(text) => text.clone(),
    }
}
