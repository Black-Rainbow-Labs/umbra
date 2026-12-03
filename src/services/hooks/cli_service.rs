//! `umbra hooks`: list the hooks for a folder, run them on a sample input, approve the project's
//! hooks, and print a session's hook runs.

use std::path::{Path, PathBuf};

use anyhow::{bail, Result};
use serde_json::{json, Value};

use super::matcher::MatchSubject;
use super::runner::Launch;
use super::trust::{approve, describe, is_approved, matcher_text, run_text};
use super::{HookRunner, HookSession};
use crate::cli::{HooksAction, HooksArgs};
use crate::models::hook::{HookEvent, HookRunRecord, HookSpec};
use crate::repositories::config_repository::load_config;
use crate::repositories::hook_repository::{load_hooks, read_records, LoadedHooks};
use crate::utils::paths::{absolute_path, project_root, umbra_home};

/// Runs one `umbra hooks` subcommand and returns the exit code.
/// @param args - the options
pub fn hooks_command(args: &HooksArgs) -> Result<i32> {
    let cwd = match &args.cwd {
        Some(dir) => absolute_path(dir),
        None => std::env::current_dir()?,
    };
    let root = project_root(&cwd);
    let loaded = load_hooks(&root, &args.config);
    for problem in &loaded.problems {
        eprintln!("umbra: {problem}");
    }
    match &args.action {
        HooksAction::List => list_hooks(&loaded, &root),
        HooksAction::Trust => trust_hooks(&loaded, &root),
        HooksAction::Log { session } => print_log(session.as_deref()),
        HooksAction::Test { event, tool, command, path } => test_hooks(&loaded, &root, &args.config, (event, tool.as_deref(), command.as_deref(), path)),
    }
}

/// Prints every hook with its matcher, command, file and whether it runs.
/// @param loaded - the hooks
/// @param root - the project folder
fn list_hooks(loaded: &LoadedHooks, root: &Path) -> Result<i32> {
    if loaded.hooks.is_empty() {
        println!("No hooks are configured for {}.", root.display());
        return Ok(0);
    }
    let project: Vec<&HookSpec> = loaded.hooks.iter().filter(|h| h.project).collect();
    let approved = is_approved(root, &project);
    for hook in &loaded.hooks {
        let trusted = if !hook.project { "trusted" } else if approved { "approved" } else { "not approved" };
        println!("{} \"{}\"{}\n  run: {}\n  file: {} ({trusted})", hook.event.key(), hook.name, matcher_text(hook), run_text(&hook.run), hook.source.display());
    }
    Ok(0)
}

/// Shows the project's hooks and records approval of them.
/// @param loaded - the hooks
/// @param root - the project folder
fn trust_hooks(loaded: &LoadedHooks, root: &Path) -> Result<i32> {
    let project: Vec<&HookSpec> = loaded.hooks.iter().filter(|h| h.project).collect();
    if project.is_empty() {
        println!("{} defines no hooks.", root.join(".umbra").join("config.toml").display());
        return Ok(0);
    }
    println!("Approving these hooks for {}:\n{}", root.display(), describe(&project));
    approve(root, &project)?;
    println!("Approved. They run in new sessions in this project until the hooks change.");
    Ok(0)
}

/// Prints the hook records of a session, one per line.
/// @param session - the session id, or None for the newest session with hook runs
fn print_log(session: Option<&str>) -> Result<i32> {
    let file = match session {
        Some(id) => umbra_home().join("trajectories").join(format!("{id}.traj.hooks.jsonl")),
        None => match newest_log() {
            Some(file) => file,
            None => bail!("no session has hook runs yet"),
        },
    };
    if !file.exists() {
        bail!("no hook runs are recorded in {}", file.display());
    }
    for record in read_records(&file) {
        println!("{}", record_line(&record));
    }
    Ok(0)
}

/// One record as a line: event, hook, exit code, time, decision, and any error or warning.
/// @param record - the record
fn record_line(record: &HookRunRecord) -> String {
    let code = record.exit_code.map(|c| c.to_string()).unwrap_or_else(|| "-".into());
    let mut line = format!("{} \"{}\" exit {code} {} ms {}", record.event, record.hook, record.duration_ms, record.decision);
    if let Some(error) = &record.error {
        line.push_str(&format!(" error: {error}"));
    }
    for warning in &record.warnings {
        line.push_str(&format!(" warning: {warning}"));
    }
    line
}

/// The newest `*.hooks.jsonl` file in the sessions folder.
fn newest_log() -> Option<PathBuf> {
    let dir = umbra_home().join("trajectories");
    std::fs::read_dir(dir).ok()?.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".hooks.jsonl")).max_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok())
}

/// Runs the hooks that match a sample input for an event and prints what each received and
/// answered. Project hooks run here even when not approved, because the person asked for it.
/// @param loaded - the hooks
/// @param root - the project folder
/// @param extra_files - the `-c` files
/// @param sample - the event, tool, command and paths of the sample input
fn test_hooks(loaded: &LoadedHooks, root: &Path, extra_files: &[PathBuf], sample: (&String, Option<&str>, Option<&str>, &Vec<String>)) -> Result<i32> {
    let (event_name, tool, command, paths) = sample;
    let Some(event) = HookEvent::parse(event_name) else { bail!("unknown event `{event_name}`. The events are {}", HookEvent::ALL.iter().map(|e| e.key()).collect::<Vec<_>>().join(", ")) };
    let config = load_config(root, extra_files)?;
    let session = HookSession { session_id: "hooks-test".into(), project_dir: root.to_path_buf(), transcript_path: std::env::temp_dir().join("umbra-hooks-test.traj.json"), run_mode: "test".into() };
    let launch = Launch { cwd: root.to_path_buf(), env: config.environment.env.clone(), shell: if config.environment.shell.is_empty() { crate::services::environment::local::find_default_shell() } else { config.environment.shell.clone() } };
    let mut runner = HookRunner::new(loaded.hooks.clone(), config.hooks.clone(), session, launch);
    let tool = tool.map(String::from).or_else(|| command.map(|_| "bash".to_string()));
    let command_wrote = event == HookEvent::PostToolUse && tool.as_deref() == Some("bash") && !paths.is_empty();
    let subject = MatchSubject { tool: tool.as_deref(), command, paths, command_wrote };
    let extra = sample_input(event, tool.as_deref(), command, paths);
    println!("input fields for {}:\n{}", event.key(), serde_json::to_string_pretty(&extra)?);
    let answers = runner.run_event(event, &subject, extra, paths);
    let records = runner.take_records();
    if records.is_empty() {
        println!("No hook matches this input.");
    }
    for (record, answered) in records.iter().zip(&answers) {
        println!("\n{}\n  stdout: {}\n  stderr: {}\n  answer: {}", record_line(record), record.stdout.trim(), record.stderr.trim(), serde_json::to_string(&answer_json(&answered.answer))?);
    }
    for notice in runner.take_notices() {
        println!("notice: {notice}");
    }
    Ok(0)
}

/// The event's own fields for a sample input.
/// @param event - the event
/// @param tool - the tool name, if any
/// @param command - the bash command, if any
/// @param paths - the files the event concerns
fn sample_input(event: HookEvent, tool: Option<&str>, command: Option<&str>, paths: &[String]) -> Value {
    let tool_input = match (tool, command) {
        (_, Some(command)) => json!({ "command": command }),
        (Some("edit"), None) => json!({ "path": paths.first().cloned().unwrap_or_default(), "old_text": "", "new_text": "" }),
        _ => json!({}),
    };
    match event {
        HookEvent::PreToolUse => json!({ "tool_name": tool.unwrap_or("bash"), "tool_input": tool_input, "tool_call_id": "test" }),
        HookEvent::PostToolUse => json!({ "tool_name": tool.unwrap_or("bash"), "tool_input": tool_input, "tool_call_id": "test", "tool_response": { "output": "", "returncode": 0, "duration_ms": 0, "changed_files": paths, "timed_out": false } }),
        HookEvent::UserPromptSubmit => json!({ "prompt": "sample prompt" }),
        HookEvent::SessionStart => json!({ "source": "new" }),
        HookEvent::PreCompact | HookEvent::PostCompact => json!({ "trigger": "manual" }),
        HookEvent::Stop => json!({ "stop_hook_active": false, "blocks_so_far": 0, "changed_files": paths, "last_assistant_message": "sample reply" }),
        HookEvent::Notification => json!({ "message": "sample notification", "kind": "turn_end" }),
        HookEvent::SessionEnd => json!({ "reason": "exit" }),
    }
}

/// What Umbra read from a hook's answer, as JSON for printing.
/// @param answer - the answer
fn answer_json(answer: &crate::models::hook::HookAnswer) -> Value {
    json!({ "decision": answer.decision, "reason": answer.reason, "context": answer.context.clone().or(answer.plain_text.clone()), "updated_input": answer.updated_input, "updated_output": answer.updated_output, "message": answer.message, "end_session": answer.end_session })
}
