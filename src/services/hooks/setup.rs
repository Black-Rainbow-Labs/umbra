//! Building a session's hooks: load every config file's hooks, decide which project hooks may
//! run, and start the runner with the folder, environment and shell they run with.

use std::path::Path;

use super::runner::Launch;
use super::trust::{approve, describe, is_approved, TrustMode};
use super::{HookRunner, HookSession};
use crate::models::config::UmbraConfig;
use crate::models::hook::HookSpec;
use crate::repositories::hook_repository::load_hooks;
use crate::utils::console::{prompt_line, Input};
use crate::utils::screen;

/// The hooks of a session. Empty when hooks are off or none are configured. Project hooks with no
/// recorded approval are asked about in the terminal, skipped with a notice otherwise, or run
/// for this run with `--trust-project-hooks`.
/// @param config - the merged config
/// @param cwd - the working folder
/// @param session - what every hook input carries
/// @param trust - how unapproved project hooks are handled
pub fn session_hooks(config: &UmbraConfig, cwd: &Path, session: HookSession, trust: TrustMode) -> HookRunner {
    if !config.hooks.enabled {
        return HookRunner::empty();
    }
    let loaded = load_hooks(&session.project_dir, &config.hooks.extra_files);
    if loaded.hooks.is_empty() && loaded.problems.is_empty() {
        return HookRunner::empty();
    }
    let (hooks, mut notices) = trusted_hooks(loaded.hooks, &session.project_dir, trust);
    notices.splice(0..0, loaded.problems);
    let launch = Launch { cwd: session.project_dir.clone(), env: hook_env(config), shell: hook_shell(config) };
    let _ = cwd;
    let mut runner = HookRunner::new(hooks, config.hooks.clone(), session, launch);
    for notice in notices {
        runner.add_notice(notice);
    }
    runner
}

/// The hooks that may run: every hook from the person's own files, and the project's hooks when
/// they are approved. Returns them with the notices to show.
/// @param hooks - every loaded hook
/// @param project_root - the project folder
/// @param trust - how unapproved project hooks are handled
pub fn trusted_hooks(hooks: Vec<HookSpec>, project_root: &Path, trust: TrustMode) -> (Vec<HookSpec>, Vec<String>) {
    let project: Vec<&HookSpec> = hooks.iter().filter(|h| h.project).collect();
    if project.is_empty() || trust == TrustMode::TrustThisRun || is_approved(project_root, &project) {
        return (hooks, Vec::new());
    }
    let allowed = trust == TrustMode::Ask && ask_to_run(project_root, &project);
    if allowed {
        return (hooks, Vec::new());
    }
    let count = project.len();
    let notice = format!("{count} project {} in {} {} not approved and did not run. Run `umbra hooks trust` in this folder to approve them", if count == 1 { "hook" } else { "hooks" }, project_root.join(".umbra").join("config.toml").display(), if count == 1 { "is" } else { "are" });
    (hooks.into_iter().filter(|h| !h.project).collect(), vec![notice])
}

/// Shows the project's hooks and asks once whether to run them. Yes records the approval.
/// @param project_root - the project folder
/// @param project - the project's hooks
fn ask_to_run(project_root: &Path, project: &[&HookSpec]) -> bool {
    show(&format!("This project defines hooks in {}:
{}", project_root.join(".umbra").join("config.toml").display(), describe(project)));
    let answer = match prompt_line("Run these hooks? They run commands on this machine. [y] yes and remember, [Enter] skip for this session: ") {
        Input::Line(line) => line,
        _ => String::new(),
    };
    if !matches!(answer.trim().to_lowercase().as_str(), "y" | "yes") {
        return false;
    }
    if let Err(error) = approve(project_root, project) {
        eprintln!("umbra: the approval could not be saved: {error}");
    }
    true
}

/// Shows text above the question: in the fullscreen view's transcript when it is open, so the
/// text is not drawn over the view, and on stdout otherwise.
/// @param text - the text
fn show(text: &str) {
    if screen::is_active() {
        screen::push_text(text);
    } else {
        println!("{text}");
    }
}

/// The environment every hook gets: the bash tool's variables. The variables Umbra sets for
/// every command are added when each hook starts, because the session's control folder opens
/// after the hooks are built.
/// @param config - the merged config
fn hook_env(config: &UmbraConfig) -> std::collections::BTreeMap<String, String> {
    config.environment.env.clone()
}

/// The shell a hook given as one string runs in: the bash tool's shell.
/// @param config - the merged config
fn hook_shell(config: &UmbraConfig) -> Vec<String> {
    if config.environment.shell.is_empty() { crate::services::environment::local::find_default_shell() } else { config.environment.shell.clone() }
}
