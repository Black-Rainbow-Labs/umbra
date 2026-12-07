//! Where the agent loop calls hooks. Each function here is called from one place in
//! `agent_service.rs` and returns at once when the session has no hook for its event, so a
//! session with no hooks runs exactly as it did before hooks existed.

use serde_json::{json, Value};

use super::Agent;
use crate::services::edit_tool_service::is_edit;
use crate::services::hooks::events::{PreToolOutcome, StopOutcome};
use crate::services::hooks::matcher::MatchSubject;
use crate::services::hooks::render::{denied_text, joined_text, HookText, FEEDBACK_TEMPLATE, STOP_TEMPLATE};
use crate::services::interaction_service::{show_event, Decision, Tone};
use crate::models::action::{Action, Observation};
use crate::models::config::Mode;
use crate::models::hook::{HookDecision, HookEvent};
use crate::models::message::Message;

/// What the hooks of one reply decided, by action index.
#[derive(Default)]
pub struct ReplyHooks {
    /// The result of a call a hook denied; the call does not run.
    pub denied: Vec<Option<Observation>>,
    /// Hook text appended to each call's result.
    pub texts: Vec<Vec<HookText>>,
    /// The hook runs that belong to each call, for `extra.hooks`.
    pub records: Vec<Vec<Value>>,
}

/// The tool name, command and files a matcher looks at for an action, before it runs.
/// @param action - the action
pub fn action_subject(action: &Action) -> (String, Option<String>, Vec<String>) {
    match action {
        Action::Bash { command, .. } => ("bash".into(), Some(command.clone()), Vec::new()),
        Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) => ("edit".into(), None, arguments["path"].as_str().map(|p| vec![p.replace('\\', "/")]).unwrap_or_default()),
        Action::Mcp { server, tool, .. } => (format!("mcp__{server}__{tool}"), None, Vec::new()),
    }
}

/// The input a hook sees for an action: `{command, timeout}` for bash, the arguments otherwise.
/// @param action - the action
pub fn action_input(action: &Action) -> Value {
    match action {
        Action::Bash { command, timeout, .. } => json!({ "command": command, "timeout": timeout }),
        Action::Mcp { arguments, .. } => arguments.clone(),
    }
}

/// The action with its input replaced by a hook's `updated_input`. A bash replacement needs a
/// `command` string; anything else is kept and a warning is returned.
/// @param action - the action
/// @param input - the replacement
pub fn replace_input(action: &Action, input: &Value) -> Result<Action, String> {
    match action {
        Action::Bash { tool_call_id, timeout, .. } => {
            let command = input["command"].as_str().ok_or("updated_input for bash has no `command` string, so the call runs as the model sent it")?;
            Ok(Action::Bash { command: command.to_string(), tool_call_id: tool_call_id.clone(), timeout: input["timeout"].as_u64().or(*timeout) })
        }
        Action::Mcp { server, tool, tool_call_id, .. } => Ok(Action::Mcp { server: server.clone(), tool: tool.clone(), arguments: input.clone(), tool_call_id: tool_call_id.clone() }),
    }
}

/// The paths of a command's changed files list, whose entries look like `M src/a.rs: 1 line added`.
/// @param changed - the entries
pub fn changed_paths(changed: &[String]) -> Vec<String> {
    changed.iter().filter_map(|entry| entry.get(2..)).map(|rest| rest.split(": ").next().unwrap_or(rest).trim().to_string()).collect()
}

/// Paths as a `paths` glob is written: relative to the working folder with `/` separators, for
/// every path inside it. A model often sends an absolute path, which would never match a glob
/// such as `src/*.js`. Paths outside the working folder keep their absolute form.
/// @param cwd - the working folder
/// @param paths - the paths the call names
pub fn relative_paths(cwd: &std::path::Path, paths: &[String]) -> Vec<String> {
    let root = cwd.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_string();
    paths.iter().map(|path| relative_path(&root, &path.replace('\\', "/"))).collect()
}

/// One path made relative to the working folder when it is inside it. Windows compares without
/// case, because its file names ignore case.
/// @param root - the working folder with `/` separators
/// @param path - the path with `/` separators
fn relative_path(root: &str, path: &str) -> String {
    let head = path.get(..root.len()).unwrap_or("");
    let same = if cfg!(windows) { head.eq_ignore_ascii_case(root) } else { head == root };
    if !root.is_empty() && same && path.as_bytes().get(root.len()) == Some(&b'/') {
        return path[root.len() + 1..].to_string();
    }
    path.trim_start_matches("./").to_string()
}

/// The permission mode as the hook input names it.
/// @param mode - the mode
pub fn mode_word(mode: Mode) -> String {
    format!("{mode:?}").to_lowercase()
}

impl Agent {
    /// Runs `pre_tool_use` hooks for every action of a reply, replaces inputs a hook updated, and
    /// returns what they decided. None when the session has no `pre_tool_use` hook.
    /// @param actions - the reply's actions, updated in place
    pub(super) fn hooks_before_tools(&mut self, actions: &mut [Action]) -> Option<(ReplyHooks, Vec<Option<HookDecision>>)> {
        if !self.parts.hooks.has(HookEvent::PreToolUse) {
            return None;
        }
        self.sync_hook_state();
        let mut reply = ReplyHooks::default();
        let mut decisions = Vec::new();
        let others = actions.len() > 1;
        for action in actions.iter_mut() {
            let outcome = self.pre_hook_for(action);
            reply.records.push(self.take_hook_records());
            if let Some(input) = &outcome.updated_input {
                match replace_input(action, input) {
                    Ok(updated) => *action = updated,
                    Err(warning) => show_event(Tone::Info, "⚠", &warning),
                }
            }
            reply.denied.push(outcome.denied_by.as_ref().map(|(name, reason)| Observation::failed("", &denied_text(name, reason, others))));
            reply.texts.push(outcome.context.clone());
            decisions.push(outcome.decision);
        }
        self.show_hook_notices();
        Some((reply, decisions))
    }

    /// Runs `pre_tool_use` hooks for one action.
    /// @param action - the action
    fn pre_hook_for(&mut self, action: &Action) -> PreToolOutcome {
        let (tool, command, paths) = action_subject(action);
        let paths = relative_paths(&self.parts.cwd, &paths);
        let subject = MatchSubject { tool: Some(&tool), command: command.as_deref(), paths: &paths, command_wrote: false };
        self.parts.hooks.pre_tool_use(&subject, &action_input(action), action.tool_call_id().unwrap_or(""))
    }

    /// The approval decision for a reply after `pre_tool_use` hooks: denied calls are left out,
    /// `allow` skips the prompt, and `ask` forces it in the terminal even in yolo mode.
    /// @param actions - the reply's actions
    /// @param decisions - each action's hook decision
    pub(super) fn confirm_with_hooks(&mut self, actions: &[Action], decisions: &[Option<HookDecision>]) -> Decision {
        let pending: Vec<Action> = actions.iter().zip(decisions).filter(|(_, d)| !matches!(d, Some(HookDecision::Deny | HookDecision::Allow))).map(|(a, _)| a.clone()).collect();
        if pending.is_empty() {
            return Decision::Run;
        }
        let forced = decisions.contains(&Some(HookDecision::Ask)) && self.parts.interaction.interactive && self.parts.interaction.mode == Mode::Yolo;
        if forced {
            self.parts.interaction.mode = Mode::Confirm;
        }
        self.notify_approval();
        let decision = match self.parts.events.confirm(&pending) {
            Some(decision) => decision,
            None => self.parts.interaction.confirm(&pending),
        };
        if forced && self.parts.interaction.mode == Mode::Confirm {
            self.parts.interaction.mode = Mode::Yolo;
        }
        decision
    }

    /// Runs `notification` hooks when an approval prompt is about to open.
    fn notify_approval(&mut self) {
        let asks = self.parts.interaction.mode == Mode::Confirm && self.parts.interaction.interactive;
        if asks && self.parts.hooks.has(HookEvent::Notification) {
            self.parts.hooks.notification("Umbra is waiting for approval to run a tool call", "approval");
            self.show_hook_notices();
        }
    }

    /// Runs `post_tool_use` hooks for an action that ran, applies an `updated_output`, and adds
    /// their feedback to the reply's hook texts.
    /// @param index - the action's place in the reply
    /// @param action - the action
    /// @param observation - its result, updated in place
    /// @param reply - the reply's hook state
    pub(super) fn hooks_after_tool(&mut self, index: usize, action: &Action, observation: &mut Observation, reply: &mut ReplyHooks) {
        self.parts.hooks.note_tool_ran();
        if !self.parts.hooks.has(HookEvent::PostToolUse) {
            return;
        }
        let (tool, command, mut paths) = action_subject(action);
        if matches!(action, Action::Bash { .. }) {
            paths = changed_paths(&observation.changed);
        }
        let paths = relative_paths(&self.parts.cwd, &paths);
        let command_wrote = matches!(action, Action::Bash { .. }) && !paths.is_empty();
        let subject = MatchSubject { tool: Some(&tool), command: command.as_deref(), paths: &paths, command_wrote };
        let response = json!({ "output": observation.output, "returncode": observation.returncode, "duration_ms": observation.duration_ms, "changed_files": paths, "timed_out": observation.exception_info.contains("timed out") });
        let before = file_stamps(&self.parts.cwd, &paths);
        let outcome = self.parts.hooks.post_tool_use(&subject, &action_input(action), action.tool_call_id().unwrap_or(""), response);
        if let Some(output) = outcome.updated_output {
            observation.output = output;
        }
        grow_to(reply, index + 1);
        reply.texts[index].extend(outcome.texts);
        let records = self.take_hook_records();
        if let Some(note) = rewritten_note(&self.parts.cwd, &before, &records) {
            reply.texts[index].push(note);
        }
        reply.records[index].extend(records);
        self.show_hook_notices();
    }

    /// The hook text for one call's result, joined and cut to the limit, or None.
    /// @param texts - the hooks' texts for that call
    pub(super) fn hook_text_for(&mut self, texts: &[HookText]) -> Option<String> {
        if texts.is_empty() {
            return None;
        }
        let limit = self.parts.hooks.output_limit();
        let spill = self.parts.hooks.next_spill();
        Some(joined_text(FEEDBACK_TEMPLATE, texts, limit, &spill))
    }

    /// Runs `stop` hooks when the model ends its turn with a reply. True when a hook held the turn
    /// open; the hook message is then in the history.
    /// @param reply - the model's final reply
    pub(super) fn stop_hooks_hold_turn(&mut self, reply: &str) -> bool {
        if !self.parts.hooks.has(HookEvent::Stop) {
            return false;
        }
        self.sync_hook_state();
        let changed = self.turn_changed_files();
        let outcome = self.parts.hooks.stop(&changed, self.changed_in_turn, reply);
        let records = self.take_hook_records();
        self.show_hook_notices();
        match outcome {
            StopOutcome::Pass => {
                self.attach_hook_records(records);
                false
            }
            StopOutcome::Capped(why) => {
                self.attach_hook_records(records);
                show_event(Tone::Info, "⚑", &why);
                self.parts.events.notice("hooks", &why);
                false
            }
            StopOutcome::Block(texts) => {
                let limit = self.parts.hooks.output_limit();
                let spill = self.parts.hooks.next_spill();
                let text = joined_text(STOP_TEMPLATE, &texts, limit, &spill);
                show_event(Tone::Info, "⚑", &format!("a stop hook kept the turn open: {}", texts.iter().map(|t| t.name.as_str()).collect::<Vec<_>>().join(", ")));
                self.messages.push(Message::user(text).with_extra(json!({ "interrupt_type": "Hook", "hooks": records })));
                true
            }
        }
    }

    /// The files this turn changed: edit paths and the changed files lists of commands since the
    /// last user message.
    fn turn_changed_files(&self) -> Vec<String> {
        let start = self.messages.iter().rposition(|m| m.extra.get("user_text").is_some()).unwrap_or(0);
        let mut files: Vec<String> = Vec::new();
        for message in &self.messages[start..] {
            let listed: Vec<String> = message.extra["changed"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
            for path in changed_paths(&listed).into_iter().chain(edit_paths(message)) {
                if !files.contains(&path) {
                    files.push(path);
                }
            }
        }
        files
    }

    /// Runs `session_start` hooks and returns their context for the first user message.
    /// @param source - `new`, `resume` or `clear`
    pub(super) fn session_start_hooks(&mut self, source: &str) -> Option<String> {
        self.show_hook_notices();
        if !self.parts.hooks.has(HookEvent::SessionStart) {
            return None;
        }
        self.sync_hook_state();
        let (texts, env) = self.parts.hooks.session_start(source);
        if !env.is_empty() {
            self.parts.environment.add_env(&env);
        }
        let records = self.take_hook_records();
        self.pending_hook_records.extend(records);
        self.show_hook_notices();
        self.hook_text_for(&texts)
    }

    /// Runs `user_prompt_submit` hooks for a line and joins their context after `started`, the
    /// `session_start` context. None when a hook refused the line; the turn then ends with the
    /// reason, unless the caller clears `prompt_refused`.
    /// @param typed - what the person typed
    /// @param started - context from `session_start`, if any
    pub(super) fn hooked_prompt(&mut self, typed: &str, started: Option<String>) -> Option<Option<String>> {
        match self.prompt_hooks(typed) {
            Err(reason) => {
                self.prompt_refused = Some(reason);
                None
            }
            Ok(context) => Some(match (started, context) {
                (Some(a), Some(b)) => Some(format!("{a}

{b}")),
                (a, b) => a.or(b),
            }),
        }
    }

    /// Adds the hook records of one call, and the path of a successful edit, to its result's extra.
    /// @param extra - the result message's extra
    /// @param index - the call's place in the reply
    /// @param action - the call
    /// @param observation - its result
    pub(super) fn hook_extra(&self, extra: &mut Value, index: usize, action: &Action, observation: &Observation) {
        let records = self.reply_hooks.as_ref().and_then(|r| r.records.get(index)).cloned().unwrap_or_default();
        append_records(extra, records);
        if let Action::Mcp { server, tool, arguments, .. } = action {
            if is_edit(server, tool) && observation.returncode == 0 {
                extra["edit_path"] = arguments["path"].clone();
            }
        }
    }

    /// Runs `user_prompt_submit` hooks for a line the person sent. Returns the context to append,
    /// or Err with the reason when a hook refused the line.
    /// @param prompt - what the person typed
    pub(super) fn prompt_hooks(&mut self, prompt: &str) -> Result<Option<String>, String> {
        if !self.parts.hooks.has(HookEvent::UserPromptSubmit) {
            return Ok(None);
        }
        self.sync_hook_state();
        let outcome = self.parts.hooks.user_prompt_submit(prompt);
        let records = self.take_hook_records();
        self.pending_hook_records.extend(records);
        self.show_hook_notices();
        if let Some((name, reason)) = outcome.blocked {
            let text = format!("the hook \"{name}\" refused this message: {reason}");
            show_event(Tone::Failure, "✗", &text);
            self.parts.events.notice("hooks", &text);
            return Err(text);
        }
        Ok(self.hook_text_for(&outcome.context))
    }

    /// The user message with hook context appended and the hook records of the message attached.
    /// @param message - the user message
    /// @param context - hook context to append, if any
    pub(super) fn with_hook_context(&mut self, mut message: Message, context: Option<String>) -> Message {
        if let Some(context) = context {
            message.content = format!("{}\n\n{context}", message.content);
        }
        let records = std::mem::take(&mut self.pending_hook_records);
        if !records.is_empty() {
            message.extra["hooks"] = json!(records);
        }
        message
    }

    /// Runs `pre_compact` hooks. Returns Err with the reason when a hook blocked a manual
    /// compaction, or the focus text the hooks added.
    /// @param trigger - `auto`, `manual` or `overflow`
    pub(super) fn pre_compact_hooks(&mut self, trigger: &str) -> Result<String, String> {
        if !self.parts.hooks.has(HookEvent::PreCompact) {
            return Ok(String::new());
        }
        self.sync_hook_state();
        let (blocked, focus) = self.parts.hooks.pre_compact(trigger);
        let records = self.take_hook_records();
        self.pending_hook_records.extend(records);
        self.show_hook_notices();
        match blocked {
            Some((name, reason)) if trigger == "manual" => Err(format!("the hook \"{name}\" blocked this compaction: {reason}")),
            _ => Ok(focus.join("\n")),
        }
    }

    /// Runs `post_compact` hooks and appends their context to the newest message.
    /// @param trigger - `auto`, `manual` or `overflow`
    pub(super) fn post_compact_hooks(&mut self, trigger: &str) {
        if !self.parts.hooks.has(HookEvent::PostCompact) {
            return;
        }
        self.sync_hook_state();
        let texts = self.parts.hooks.post_compact(trigger);
        let mut records = std::mem::take(&mut self.pending_hook_records);
        records.extend(self.take_hook_records());
        self.show_hook_notices();
        let context = self.hook_text_for(&texts);
        if let Some(last) = self.messages.last_mut() {
            if let Some(context) = context {
                last.content = format!("{}\n\n{context}", last.content);
            }
            append_records(&mut last.extra, records);
        }
    }

    /// Runs `notification` hooks at the end of a turn in the terminal.
    pub(super) fn turn_end_hooks(&mut self) {
        if self.parts.interaction.interactive && self.parts.hooks.has(HookEvent::Notification) {
            self.parts.hooks.notification("Umbra finished its turn and is waiting for you", "turn_end");
            self.take_hook_records();
            self.show_hook_notices();
        }
    }

    /// Runs `session_end` hooks and stops persistent hooks.
    /// @param reason - `exit`, `interrupt`, `limit` or `error`
    pub(super) fn session_end_hooks(&mut self, reason: &str) {
        if self.parts.hooks.has(HookEvent::SessionEnd) {
            self.parts.hooks.session_end(reason);
            self.take_hook_records();
            self.show_hook_notices();
        }
        self.parts.hooks.close();
    }

    /// The reason a hook gave for ending the session, if one asked.
    pub(super) fn hook_end_request(&mut self) -> Option<String> {
        if self.parts.hooks.is_empty() {
            return None;
        }
        self.parts.hooks.take_end_request()
    }

    /// True when `edit` would write a file that defines this session's hooks, which it refuses.
    /// @param arguments - the edit call's arguments
    pub(super) fn edit_writes_hook_config(&self, arguments: &Value) -> bool {
        if self.parts.hooks.is_empty() {
            return false;
        }
        let Some(path) = arguments["path"].as_str() else { return false };
        self.parts.hooks.defines_hooks(&self.parts.cwd.join(path))
    }

    /// Shows a notice when a command changed a file that defines this session's hooks.
    pub(super) fn check_hook_config_changes(&mut self) {
        if self.parts.hooks.is_empty() {
            return;
        }
        for file in self.parts.hooks.changed_sources() {
            let text = format!("{} defines hooks for this session and was changed. The changed hooks do not run in this session; project hooks need approval again with `umbra hooks trust`", file.display());
            show_event(Tone::Info, "⚠", &text);
            self.parts.events.notice("hooks", &text);
        }
    }

    /// Gives the hooks the permission mode and the model they report.
    fn sync_hook_state(&mut self) {
        let mode = mode_word(self.parts.interaction.mode);
        self.parts.hooks.set_state(&mode, &self.parts.config.model);
    }

    /// Takes the hook records made since the last call, as JSON.
    fn take_hook_records(&mut self) -> Vec<Value> {
        self.parts.hooks.take_records().into_iter().filter_map(|r| serde_json::to_value(r).ok()).collect()
    }

    /// Attaches hook records to the newest message.
    /// @param records - the records
    fn attach_hook_records(&mut self, records: Vec<Value>) {
        if let Some(last) = self.messages.last_mut() {
            append_records(&mut last.extra, records);
        }
    }

    /// Shows the hooks' notices at the terminal and in the editor.
    pub(super) fn show_hook_notices(&mut self) {
        for notice in self.parts.hooks.take_notices() {
            if crate::utils::console::is_quiet() {
                eprintln!("umbra: {notice}");
            }
            show_event(Tone::Warning, "⚠", &notice);
            self.parts.events.notice("hooks", &notice);
        }
    }
}

/// The size and modified time of each file, to see later whether a hook rewrote it.
/// @param cwd - the folder relative paths start from
/// @param paths - the files
fn file_stamps(cwd: &std::path::Path, paths: &[String]) -> Vec<(String, Option<(u64, std::time::SystemTime)>)> {
    paths.iter().map(|p| (p.clone(), std::fs::metadata(cwd.join(p)).ok().and_then(|m| Some((m.len(), m.modified().ok()?))))).collect()
}

/// The note for the model when `post_tool_use` hooks changed a file the call had just written,
/// as a formatter does, so its next edit starts from the current content. None when no hook ran
/// or no file changed.
/// @param cwd - the folder relative paths start from
/// @param before - the files' stamps before the hooks ran
/// @param records - the hook runs, whose first hook names the note
fn rewritten_note(cwd: &std::path::Path, before: &[(String, Option<(u64, std::time::SystemTime)>)], records: &[Value]) -> Option<HookText> {
    let name = records.iter().find(|r| r["decision"] != "background").and_then(|r| r["hook"].as_str())?;
    let paths: Vec<String> = before.iter().map(|(p, _)| p.clone()).collect();
    let changed: Vec<String> = file_stamps(cwd, &paths).into_iter().zip(before).filter(|((_, now), (_, was))| now != was).map(|((p, _), _)| p).collect();
    if changed.is_empty() {
        return None;
    }
    let text = format!("After this call a hook changed {}. The file now differs from what the call wrote; read it again before editing it.", changed.join(", "));
    Some(HookText { name: name.to_string(), exit_code: None, text })
}

/// Grows the per action lists of a reply's hook state to `len`.
/// @param reply - the hook state
/// @param len - the length needed
pub fn grow_to(reply: &mut ReplyHooks, len: usize) {
    while reply.texts.len() < len {
        reply.texts.push(Vec::new());
    }
    while reply.records.len() < len {
        reply.records.push(Vec::new());
    }
    while reply.denied.len() < len {
        reply.denied.push(None);
    }
}

/// Adds hook records to a message's `extra.hooks`.
/// @param extra - the message's extra
/// @param records - the records
fn append_records(extra: &mut Value, records: Vec<Value>) {
    if records.is_empty() {
        return;
    }
    if !extra.is_object() {
        *extra = json!({});
    }
    let list = extra.as_object_mut().expect("object").entry("hooks").or_insert_with(|| json!([]));
    if let Some(array) = list.as_array_mut() {
        array.extend(records);
    }
}

/// The path of a successful `edit` call recorded in a tool result message, if it is one.
/// @param message - a history message
fn edit_paths(message: &Message) -> Vec<String> {
    message.extra["edit_path"].as_str().map(|p| vec![p.to_string()]).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::relative_paths;

    #[test]
    fn a_path_inside_the_working_folder_becomes_relative_and_others_stay_as_they_are() {
        let cwd = if cfg!(windows) { std::path::Path::new(r"C:\work\proj") } else { std::path::Path::new("/work/proj") };
        let inside = if cfg!(windows) { r"c:\Work\proj\src\a.js" } else { "/work/proj/src/a.js" };
        let outside = if cfg!(windows) { r"C:\work\projects\b.js" } else { "/work/projects/b.js" };
        let got = relative_paths(cwd, &[inside.to_string(), outside.to_string(), "./src/c.js".to_string(), "d.js".to_string()]);
        assert_eq!(got[0], "src/a.js");
        assert_eq!(got[1], outside.replace('\\', "/"));
        assert_eq!(&got[2..], ["src/c.js", "d.js"]);
    }
}
