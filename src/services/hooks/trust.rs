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

/// The hash of a project's hooks: every field that changes what runs or when, in configuration
/// order, and the content of each file a hook's `run` names, so a changed hook script needs
/// approval again too.
/// @param project_root - the folder relative paths in `run` start from
/// @param hooks - the project's hooks
pub fn project_hash(project_root: &Path, hooks: &[&HookSpec]) -> String {
    let mut digest = Sha256::new();
    for hook in hooks {
        let fields = json!([hook.event.key(), hook.name, hook.tool, hook.command, hook.paths, hook.run, hook.timeout, hook.on_error, hook.background, hook.persistent, hook.when_changed]);
        digest.update(fields.to_string().as_bytes());
        for file in run_files(project_root, &hook.run) {
            digest.update(file.to_string_lossy().as_bytes());
            digest.update(std::fs::read(&file).unwrap_or_default());
        }
    }
    digest.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// The files a hook's `run` list names that exist, read from the project folder when relative.
/// The program itself is left out when it is found on PATH, because it is not part of the project.
/// A string `run` names no files this way.
/// @param project_root - the project folder
/// @param run - the hook's `run`
fn run_files(project_root: &Path, run: &crate::models::hook::HookRun) -> Vec<std::path::PathBuf> {
    let crate::models::hook::HookRun::Args(args) = run else { return Vec::new() };
    args.iter().map(|arg| { let path = Path::new(arg); if path.is_absolute() { path.to_path_buf() } else { project_root.join(path) } }).filter(|path| path.is_file() && std::fs::metadata(path).is_ok_and(|m| m.len() <= 1_000_000)).collect()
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
    hooks.is_empty() || read_trusted().get(&project_key(project_root)) == Some(&project_hash(project_root, hooks))
}

/// Records approval of the project's current hooks.
/// @param project_root - the project folder
/// @param hooks - the project's hooks
pub fn approve(project_root: &Path, hooks: &[&HookSpec]) -> std::io::Result<()> {
    write_trusted(&project_key(project_root), &project_hash(project_root, hooks))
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
