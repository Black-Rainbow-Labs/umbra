//! One function per event: it runs the matching hooks and combines their answers into what Umbra
//! should do. For `pre_tool_use` any deny wins, then any ask, then any allow. When two hooks
//! replace the same input, the first in configuration order wins and a warning is recorded.
//! Context from several hooks is kept in configuration order, each under its hook's name.

use serde_json::{json, Value};

use super::matcher::MatchSubject;
use super::render::{unchanged_text, HookText};
use super::{Answered, HookRunner};
use crate::models::hook::{HookDecision, HookEvent};

/// What `pre_tool_use` hooks decided for one tool call.
#[derive(Debug, Clone, Default)]
pub struct PreToolOutcome {
    pub decision: Option<HookDecision>,
    /// The hook that denied the call and its reason.
    pub denied_by: Option<(String, String)>,
    pub updated_input: Option<Value>,
    pub context: Vec<HookText>,
}

/// What `post_tool_use` hooks added to one tool call's result.
#[derive(Debug, Clone, Default)]
pub struct PostToolOutcome {
    pub texts: Vec<HookText>,
    pub updated_output: Option<String>,
}

/// What `user_prompt_submit` hooks decided for a line the person sent.
#[derive(Debug, Clone, Default)]
pub struct PromptOutcome {
    /// The hook that refused the line and its reason.
    pub blocked: Option<(String, String)>,
    pub context: Vec<HookText>,
}

/// What a stop hook decided at the end of a turn.
#[derive(Debug, Clone)]
pub enum StopOutcome {
    /// No hook blocked: the turn ends.
    Pass,
    /// The turn continues with this feedback.
    Block(Vec<HookText>),
    /// A hook blocked, but the turn ends anyway, for this reason.
    Capped(String),
}

/// What the stop hooks remember within a turn.
#[derive(Debug, Clone, Default)]
pub struct StopState {
    /// Blocks in a row this turn.
    pub blocks: u32,
    /// The feedback of the last block.
    pub last_feedback: Option<String>,
    /// True when a tool call ran since the last block.
    pub tool_ran: bool,
}

/// The subject of an event that has no tool and no files.
fn no_subject() -> MatchSubject<'static> {
    MatchSubject::default()
}

impl HookRunner {
    /// Starts a new turn: the stop count and each hook's last feedback are cleared.
    pub fn start_turn(&mut self) {
        self.stop = StopState::default();
        self.last_feedback.clear();
    }

    /// Notes that a tool call ran, which a repeated stop feedback is judged against.
    pub fn note_tool_ran(&mut self) {
        self.stop.tool_ran = true;
    }

    /// Runs `session_start` hooks. Returns the context for the first user message; variables the
    /// hooks set are kept for later hooks and returned for the environment.
    /// @param source - `new`, `resume` or `clear`
    pub fn session_start(&mut self, source: &str) -> (Vec<HookText>, std::collections::BTreeMap<String, String>) {
        if !self.has(HookEvent::SessionStart) {
            return Default::default();
        }
        let answers = self.run_event(HookEvent::SessionStart, &no_subject(), json!({ "source": source }), &[]);
        let mut env = std::collections::BTreeMap::new();
        for answered in &answers {
            env.extend(answered.answer.env.clone());
        }
        self.add_env(&env);
        (context_texts(&answers, true), env)
    }

    /// Runs `user_prompt_submit` hooks for a line the person sent.
    /// @param prompt - the line's text
    pub fn user_prompt_submit(&mut self, prompt: &str) -> PromptOutcome {
        if !self.has(HookEvent::UserPromptSubmit) {
            return PromptOutcome::default();
        }
        let answers = self.run_event(HookEvent::UserPromptSubmit, &no_subject(), json!({ "prompt": prompt }), &[]);
        let blocked = answers.iter().find(|a| a.answer.decision == Some(HookDecision::Block)).map(|a| (a.name.clone(), a.answer.reason.clone().unwrap_or_default()));
        PromptOutcome { blocked, context: context_texts(&answers, true) }
    }

    /// Runs `pre_tool_use` hooks for one tool call.
    /// @param subject - the tool name, the bash command, and for `edit` the file about to change
    /// @param tool_input - the call's arguments
    /// @param call_id - the call's id
    pub fn pre_tool_use(&mut self, subject: &MatchSubject, tool_input: &Value, call_id: &str) -> PreToolOutcome {
        if !self.has(HookEvent::PreToolUse) {
            return PreToolOutcome::default();
        }
        let mut extra = json!({ "tool_name": subject.tool.unwrap_or(""), "tool_input": tool_input, "tool_call_id": call_id });
        if let Some(agent) = &self.agent {
            extra["agent"] = agent.clone();
        }
        let answers = self.run_event(HookEvent::PreToolUse, subject, extra, subject.paths);
        let mut outcome = PreToolOutcome { context: context_texts(&answers, false), ..Default::default() };
        let pick = |wanted: HookDecision| answers.iter().find(|a| a.answer.decision == Some(wanted));
        if let Some(denier) = pick(HookDecision::Deny) {
            outcome.decision = Some(HookDecision::Deny);
            outcome.denied_by = Some((denier.name.clone(), denier.answer.reason.clone().unwrap_or_else(|| "no reason was given".into())));
        } else if pick(HookDecision::Ask).is_some() {
            outcome.decision = Some(HookDecision::Ask);
        } else if pick(HookDecision::Allow).is_some() {
            outcome.decision = Some(HookDecision::Allow);
        }
        outcome.updated_input = self.first_update(&answers, |a| a.answer.updated_input.clone(), "input");
        outcome
    }

    /// Runs `post_tool_use` hooks for one tool call that ran. A block's reason and any context
    /// are feedback for the model; feedback the same as the hook's last feedback this turn
    /// becomes one line saying so.
    /// @param subject - the tool name, the bash command, and the files the call changed
    /// @param tool_input - the call's arguments
    /// @param call_id - the call's id
    /// @param response - `output`, `returncode`, `duration_ms`, `changed_files` and `timed_out`
    pub fn post_tool_use(&mut self, subject: &MatchSubject, tool_input: &Value, call_id: &str, response: Value) -> PostToolOutcome {
        if !self.has(HookEvent::PostToolUse) {
            return PostToolOutcome::default();
        }
        let mut extra = json!({ "tool_name": subject.tool.unwrap_or(""), "tool_input": tool_input, "tool_call_id": call_id, "tool_response": response });
        if let Some(agent) = &self.agent {
            extra["agent"] = agent.clone();
        }
        let answers = self.run_event(HookEvent::PostToolUse, subject, extra, subject.paths);
        let updated_output = self.first_update(&answers, |a| a.answer.updated_output.clone(), "output");
        let mut texts = Vec::new();
        for answered in &answers {
            let feedback = feedback_of(answered);
            if feedback.trim().is_empty() {
                continue;
            }
            let repeated = self.last_feedback.insert(answered.name.clone(), feedback.clone()).is_some_and(|last| last == feedback);
            let text = if repeated { unchanged_text(&answered.name) } else { feedback };
            texts.push(HookText { name: answered.name.clone(), exit_code: answered.exit_code, text });
        }
        PostToolOutcome { texts, updated_output }
    }

    /// Runs `pre_compact` hooks. Returns the hook and reason that blocked a manual compaction, if
    /// one did, and the focus text the hooks added for the summary.
    /// @param trigger - `auto`, `manual` or `overflow`
    pub fn pre_compact(&mut self, trigger: &str) -> (Option<(String, String)>, Vec<String>) {
        if !self.has(HookEvent::PreCompact) {
            return Default::default();
        }
        let answers = self.run_event(HookEvent::PreCompact, &no_subject(), json!({ "trigger": trigger }), &[]);
        let blocked = answers.iter().find(|a| a.answer.decision == Some(HookDecision::Block)).map(|a| (a.name.clone(), a.answer.reason.clone().unwrap_or_default()));
        (blocked, answers.iter().filter_map(|a| a.answer.context.clone()).collect())
    }

    /// Runs `post_compact` hooks and returns their context.
    /// @param trigger - `auto`, `manual` or `overflow`
    pub fn post_compact(&mut self, trigger: &str) -> Vec<HookText> {
        if !self.has(HookEvent::PostCompact) {
            return Vec::new();
        }
        let answers = self.run_event(HookEvent::PostCompact, &no_subject(), json!({ "trigger": trigger }), &[]);
        context_texts(&answers, true)
    }

    /// Runs `stop` hooks when the model ends its turn. A block continues the turn, until stop
    /// hooks have held it open `max_stop_blocks` times in a row, or a hook gives the same feedback
    /// twice in a row with no tool call between.
    /// @param changed - the files the turn changed
    /// @param changed_in_turn - true when the turn changed a file
    /// @param last_message - the model's final reply
    pub fn stop(&mut self, changed: &[String], changed_in_turn: bool, last_message: &str) -> StopOutcome {
        if !self.has(HookEvent::Stop) {
            return StopOutcome::Pass;
        }
        let extra = json!({ "stop_hook_active": self.stop.blocks > 0, "blocks_so_far": self.stop.blocks, "changed_files": changed, "last_assistant_message": last_message });
        let skip_unchanged = !changed_in_turn;
        let answers = self.run_stop_hooks(extra, changed, skip_unchanged);
        let blocking: Vec<&Answered> = answers.iter().filter(|a| a.answer.decision == Some(HookDecision::Block)).collect();
        if blocking.is_empty() {
            self.stop = StopState::default();
            return StopOutcome::Pass;
        }
        let texts: Vec<HookText> = blocking.iter().map(|a| HookText { name: a.name.clone(), exit_code: a.exit_code, text: a.answer.reason.clone().unwrap_or_default() }).collect();
        let feedback = texts.iter().map(|t| t.text.as_str()).collect::<Vec<_>>().join("\n");
        self.judge_stop_block(texts, feedback)
    }

    /// Decides whether a stop block holds the turn open or the turn ends anyway.
    /// @param texts - the blocking hooks' feedback
    /// @param feedback - the feedback joined, to compare with the last block's
    fn judge_stop_block(&mut self, texts: Vec<HookText>, feedback: String) -> StopOutcome {
        let max = self.config.max_stop_blocks;
        if self.stop.blocks >= max {
            self.stop = StopState::default();
            return StopOutcome::Capped(format!("stop hooks held this turn open {max} times in a row, the most `hooks.max_stop_blocks` allows, so the turn ends"));
        }
        if self.stop.last_feedback.as_deref() == Some(feedback.as_str()) && !self.stop.tool_ran {
            self.stop = StopState::default();
            return StopOutcome::Capped("a stop hook gave the same feedback twice in a row with no tool call between, so the turn ends".into());
        }
        self.stop.blocks += 1;
        self.stop.last_feedback = Some(feedback);
        self.stop.tool_ran = false;
        StopOutcome::Block(texts)
    }

    /// Runs the stop hooks that apply: a hook with `when_changed` is left out when the turn
    /// changed no file.
    /// @param extra - the event's own fields
    /// @param changed - the files the turn changed
    /// @param skip_unchanged - true when the turn changed no file
    fn run_stop_hooks(&mut self, extra: Value, changed: &[String], skip_unchanged: bool) -> Vec<Answered> {
        if !skip_unchanged {
            return self.run_event(HookEvent::Stop, &MatchSubject { tool: None, command: None, paths: changed, command_wrote: false }, extra, changed);
        }
        let saved: Vec<bool> = self.hooks.iter().map(|h| h.spec.when_changed).collect();
        let hidden: Vec<usize> = saved.iter().enumerate().filter(|(_, w)| **w).map(|(i, _)| i).collect();
        let events: Vec<_> = hidden.iter().map(|&i| std::mem::replace(&mut self.hooks[i].spec.event, HookEvent::SessionEnd)).collect();
        let answers = self.run_event(HookEvent::Stop, &MatchSubject { tool: None, command: None, paths: changed, command_wrote: false }, extra, changed);
        for (&i, event) in hidden.iter().zip(events) {
            self.hooks[i].spec.event = event;
        }
        answers
    }

    /// Runs `notification` hooks. Their answers have no effect.
    /// @param message - what Umbra is waiting for
    /// @param kind - `approval` or `turn_end`
    pub fn notification(&mut self, message: &str, kind: &str) {
        if self.has(HookEvent::Notification) {
            self.run_event(HookEvent::Notification, &no_subject(), json!({ "message": message, "kind": kind }), &[]);
        }
    }

    /// Runs `session_end` hooks. Their answers have no effect.
    /// @param reason - `exit`, `interrupt`, `limit` or `error`
    pub fn session_end(&mut self, reason: &str) {
        if self.has(HookEvent::SessionEnd) {
            self.run_event(HookEvent::SessionEnd, &no_subject(), json!({ "reason": reason }), &[]);
        }
    }

    /// The first replacement in configuration order, with a notice when another hook also gave one.
    /// @param answers - the hooks' answers
    /// @param pick - reads the replacement from an answer
    /// @param what - `input` or `output`, for the notice
    fn first_update<T>(&mut self, answers: &[Answered], pick: impl Fn(&Answered) -> Option<T>, what: &str) -> Option<T> {
        let mut found = answers.iter().filter_map(|a| pick(a).map(|v| (a.name.clone(), v)));
        let (first_name, first) = found.next()?;
        for (other, _) in found {
            self.notices.push(format!("hooks \"{first_name}\" and \"{other}\" both replaced the tool {what}; the first in configuration order was used"));
        }
        Some(first)
    }
}

/// The context of each answer as hook texts. With `plain` set, stdout that was not JSON counts
/// as context too, as it does on `session_start`, `user_prompt_submit` and `post_compact`.
/// @param answers - the hooks' answers
/// @param plain - true when plain stdout is context
fn context_texts(answers: &[Answered], plain: bool) -> Vec<HookText> {
    answers.iter().filter_map(|a| {
        let text = a.answer.context.clone().or_else(|| if plain { a.answer.plain_text.clone() } else { None })?;
        Some(HookText { name: a.name.clone(), exit_code: None, text })
    }).collect()
}

/// A `post_tool_use` hook's feedback: a block's reason, then any context.
/// @param answered - one hook's answer
fn feedback_of(answered: &Answered) -> String {
    let mut parts = Vec::new();
    if answered.answer.decision == Some(HookDecision::Block) {
        parts.extend(answered.answer.reason.clone());
    }
    parts.extend(answered.answer.context.clone());
    parts.join("\n")
}
