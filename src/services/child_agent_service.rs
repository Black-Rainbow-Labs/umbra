//! Runs one `task` call as a sub agent (tasks/umbra-sub-agents-tdd.md, sections 6.4 to 6.12).
//!
//! The child is a second `Agent` value driven with `start_turn_limits` and `run_turn`, the way the
//! ACP server drives an agent. It gets a provider of its own and the parent's environment, hooks
//! and events for the length of the call, and it writes a journal of its own. It is never run with
//! `run` and never closed, so the parent's MCP servers and control folder stay as they are. This
//! file is a child module of `agent_service`, like `agent_hooks.rs`, so it reaches the agent's
//! fields.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::Instant;

use serde_json::{json, Value};

use super::Agent;
use crate::models::action::{Action, Observation};
use crate::models::context::McpTool;
use crate::models::message::{Message, Role};
use crate::models::sub_agent::{AgentKind, ChildCommand, ChildOutcome, ChildSpec, ChildStatus, ContextChoice, SubAgentRecord};
use crate::services::agent_events::AgentEvents;
use crate::services::environment::Environment;
use crate::services::hooks::HookRunner;
use crate::services::interaction_service::Decision;
use crate::services::prompt_service::render_observation;
use crate::services::providers::create_provider;
use crate::services::task_result_service::{changed_files, compose_result};
use crate::services::task_tool_service::{brief_text, child_spec, directive_text, parse_task_call, LAST_STEP, NOT_RUN_YET, STARTED_NOTE};
use crate::utils::interrupt;

/// What makes an `Agent` a child: its number and agent, the parent's callable tools, its step
/// limit, and where its own messages start.
pub(super) struct ChildRole {
    /// 1 for the session's first child.
    pub number: u32,
    /// The agent that runs.
    pub agent: AgentKind,
    /// The parent's callable tools, so a call the parent could make parses the same way.
    pub callable: Vec<McpTool>,
    /// The most requests the child makes.
    pub steps: u32,
    /// True once the last step message was sent.
    pub last_step_sent: bool,
    /// How many messages the child started with.
    pub fork_len: usize,
    /// True when the child started with a copy of the parent's conversation.
    pub inherited: bool,
}

/// The parent's events while a child runs: the child's actions go to the parent's front end as
/// child actions, confirmations and notices pass through, and replies and usage are dropped.
struct ChildEvents {
    parent: Rc<RefCell<Option<Box<dyn AgentEvents>>>>,
    number: u32,
    agent: AgentKind,
}

impl AgentEvents for ChildEvents {
    /// Reports a child's action as started.
    fn action_started(&mut self, index: usize, action: &Action) {
        if let Some(events) = self.parent.borrow_mut().as_mut() {
            events.child_action(self.number, self.agent.name(), index, action, None);
        }
    }

    /// Reports a child's action with its result.
    fn action_finished(&mut self, index: usize, action: &Action, observation: &Observation) {
        if let Some(events) = self.parent.borrow_mut().as_mut() {
            events.child_action(self.number, self.agent.name(), index, action, Some(observation));
        }
    }

    /// Passes a notice to the parent's front end.
    fn notice(&mut self, label: &str, text: &str) {
        if let Some(events) = self.parent.borrow_mut().as_mut() {
            events.notice(label, text);
        }
    }

    /// Lets the parent's front end ask for permission, as ACP does.
    fn confirm(&mut self, actions: &[Action]) -> Option<Decision> {
        self.parent.borrow_mut().as_mut().and_then(|events| events.confirm(actions))
    }
}

/// The environment the parent holds while its own is lent to a child. It is never used: the
/// parent does nothing while the child runs.
struct LentEnvironment;

impl Environment for LentEnvironment {
    /// Never called while lent.
    fn execute(&mut self, _command: &str) -> Observation {
        Observation::failed("", "The environment is in use by a sub agent.")
    }

    /// Never called while lent.
    fn template_vars(&self) -> Value {
        json!({})
    }

    /// Never called while lent.
    fn describe(&self) -> Value {
        json!({})
    }
}

impl Agent {
    /// Returns true when the `task` tool is offered: the setting on, tool mode, the reply style,
    /// and not inside a child.
    pub(super) fn task_tool_on(&self) -> bool {
        let config = &self.parts.config;
        config.agents.enabled && config.action_format == crate::models::config::ActionFormat::Tools && config.finish == crate::models::config::Finish::Reply && self.child.is_none()
    }

    /// Runs one `task` call and returns its result. A bad call is refused with the reason; a call
    /// in plan mode may only use `explore`.
    /// @param arguments - the call's arguments
    pub(super) fn run_task_call(&mut self, arguments: &Value) -> Observation {
        let (agent, prompt) = match parse_task_call(arguments) {
            Ok(call) => call,
            Err(reason) => return Observation::failed("", &reason),
        };
        if agent == AgentKind::General && self.parts.session.plan.phase == crate::models::plan::PlanPhase::Planning {
            return Observation::failed("", "Refused while planning. The general agent changes files, and no file may change until the plan is approved. Use explore to read, and put the change in the plan.");
        }
        let left = (self.parts.config.step_limit > 0).then(|| self.parts.config.step_limit.saturating_sub(self.stats.api_calls - self.baseline.0));
        let spec = child_spec(&self.parts.config, agent, prompt, left);
        if spec.context == ContextChoice::Inherit {
            self.compact_if_needed();
        }
        match self.build_child(&spec) {
            Ok(child) => self.drive_child(child, &spec),
            Err(error) => Observation::failed("", &format!("The sub task could not start: {error:#}")),
        }
    }

    /// Builds the child `Agent`: its config, a provider of its own, the parent's environment and
    /// hooks lent for the call, its first messages and its journal.
    /// @param spec - the checked call
    fn build_child(&mut self, spec: &ChildSpec) -> anyhow::Result<Agent> {
        let number = self.sub_agents.len() as u32 + 1;
        let config = self.child_config(spec, number);
        let provider = crate::services::providers::replay::as_child(number, || create_provider(&config, &config.model))?;
        let messages = match spec.context {
            ContextChoice::Inherit => self.inherited_messages(spec),
            ContextChoice::Fresh => self.fresh_messages(spec),
        };
        let trajectory_path = child_trajectory_path(&self.parts.trajectory_path, number);
        let mut vars = self.parts.vars.clone();
        vars["unattended"] = json!(true);
        let parent_events = Rc::new(RefCell::new(Some(std::mem::replace(&mut self.parts.events, Box::new(super::super::agent_events::NoEvents)))));
        let parts = super::AgentParts {
            config,
            provider,
            environment: std::mem::replace(&mut self.parts.environment, Box::new(LentEnvironment)),
            mcp: self.parts.mcp.clone(),
            interaction: self.parts.interaction.for_child(),
            context: self.parts.context.clone(),
            vars,
            trajectory_path: trajectory_path.clone(),
            config_record: self.parts.config_record.clone(),
            cwd: self.parts.cwd.clone(),
            session: child_session(&self.parts.session),
            events: Box::new(ChildEvents { parent: parent_events.clone(), number, agent: spec.agent }),
            hooks: lend_hooks(&mut self.parts.hooks, number, spec.agent),
            system_append: String::new(),
        };
        self.lent_events = Some(parent_events);
        let mut child = Agent::new(parts);
        child.adopt_parent_tools(self, spec, number, messages.len());
        child.journal = if spec.context == ContextChoice::Inherit {
            crate::repositories::journal_repository::JournalWriter::forked(super::journal_path(&trajectory_path), &messages, &super::journal_path(&self.parts.trajectory_path))
        } else {
            crate::repositories::journal_repository::JournalWriter::new(super::journal_path(&trajectory_path))
        };
        child.messages = messages;
        Ok(child)
    }

    /// The child's config: the parent's, with memory, the turn end checks and the hooks of the
    /// session start off, the child's own step limit, what is left of the parent's cost and time
    /// limits, and the parent's context window, so the child does not ask the server again.
    /// @param spec - the checked call
    /// @param number - the child's number, sent in the `x-umbra-agent` header
    fn child_config(&mut self, spec: &ChildSpec, number: u32) -> crate::models::config::UmbraConfig {
        let window = self.context_window();
        let mut config = self.parts.config.clone();
        config.memory.enabled = false;
        config.finish_check = false;
        config.requirement_check = "off".into();
        config.step_limit = spec.steps;
        config.output = String::new();
        config.compaction.context_window = window;
        config.compaction.max_context_tokens = 0;
        tag_child_requests(&mut config, spec.agent, number);
        if config.cost_limit > 0.0 {
            config.cost_limit = (config.cost_limit - (self.stats.instance_cost - self.baseline.1)).max(0.0001);
        }
        if config.wall_time_limit_seconds > 0 {
            config.wall_time_limit_seconds = config.wall_time_limit_seconds.saturating_sub(self.started.elapsed().as_secs()).max(1);
        }
        config
    }

    /// Copies the parent's tools into the child, so its requests start with the same bytes, and
    /// marks it a child.
    /// @param parent - the parent agent
    /// @param spec - the checked call
    /// @param number - the child's number
    /// @param fork_len - how many messages the child starts with
    fn adopt_parent_tools(&mut self, parent: &Agent, spec: &ChildSpec, number: u32, fork_len: usize) {
        self.tools = parent.tools.clone();
        self.mcp_tools = parent.mcp_tools.clone();
        self.deferred = parent.deferred;
        self.loaded = parent.loaded.clone();
        self.mcp_version = parent.mcp_version;
        self.compaction.tools_tokens = parent.compaction.tools_tokens;
        self.child = Some(ChildRole { number, agent: spec.agent, callable: parent.callable_tools(), steps: spec.steps, last_step_sent: false, fork_len, inherited: spec.context == ContextChoice::Inherit });
    }

    /// The first messages of a child with the inherited context: the parent's messages, the
    /// results of this reply's earlier calls, the directive as the result of this call, and a
    /// "not run yet" result for each later call (section 6.4). With `agents.directive_place` set
    /// to `message`, this call's result is a short note and the directive is a user message after
    /// every result.
    /// @param spec - the checked call
    fn inherited_messages(&self, spec: &ChildSpec) -> Vec<Message> {
        let mut messages = self.messages.clone();
        let Some((actions, outputs)) = self.reply_progress.as_ref() else { return messages };
        let as_message = self.parts.config.agents.directive_place == "message";
        let vars = self.template_vars("");
        let index = outputs.len();
        for (position, action) in actions.iter().enumerate() {
            let Some(id) = action.tool_call_id() else { continue };
            let content = match position {
                p if p < index => render_observation(&self.templates.observation, &vars, &outputs[p]).unwrap_or_else(|_| outputs[p].output.clone()),
                p if p == index && as_message => STARTED_NOTE.to_string(),
                p if p == index => directive_text(spec),
                _ => NOT_RUN_YET.to_string(),
            };
            messages.push(Message::tool(id, content));
        }
        if as_message {
            messages.push(Message::user(directive_text(spec)));
        }
        messages
    }

    /// The first messages of a child with a fresh context: the parent's system message and one
    /// brief that holds the task, the line of `agents.brief_read_less` when it is on, and, unless
    /// `agents.brief_request` is off, the person's messages of this turn.
    /// @param spec - the checked call
    fn fresh_messages(&self, spec: &ChildSpec) -> Vec<Message> {
        let system = self.messages.first().cloned().unwrap_or_else(|| Message::system(""));
        let request = if self.parts.config.agents.brief_request { person_messages_of_turn(&self.messages) } else { String::new() };
        let shell = self.shell_cwd().filter(|dir| dir != "." && !dir.is_empty()).unwrap_or_default();
        vec![system, Message::user(brief_text(spec, &request, &shell, self.parts.config.agents.brief_read_less))]
    }

    /// Runs the child to the end of its turn, gives back what was lent, adds its numbers to the
    /// parent's, and builds the result.
    /// @param child - the child agent
    /// @param spec - the checked call
    fn drive_child(&mut self, mut child: Agent, spec: &ChildSpec) -> Observation {
        let clock = Instant::now();
        let number = child.child.as_ref().map_or(0, |role| role.number);
        self.notify_child(number, spec, None);
        child.start_turn_limits();
        let end = child.run_turn();
        child.save();
        let outcome = child_outcome(&child, &end.status, &end.submission, clock.elapsed().as_secs_f64());
        self.take_back(&mut child);
        self.add_child_stats(&outcome);
        if outcome.status == ChildStatus::Interrupted {
            interrupt::raise();
        }
        let observation = self.child_observation(spec, &outcome, number);
        self.notify_child(number, spec, Some(&outcome));
        observation
    }

    /// Tells the parent's front end that a child started or ended.
    /// @param number - the child's number
    /// @param spec - the checked call
    /// @param outcome - None when it starts, the outcome when it ends
    fn notify_child(&mut self, number: u32, spec: &ChildSpec, outcome: Option<&ChildOutcome>) {
        let first = spec.prompt.lines().next().unwrap_or("").to_string();
        match outcome {
            None => self.parts.events.child_started(number, spec.agent.name(), &first),
            Some(outcome) => self.parts.events.child_finished(number, spec.agent.name(), outcome.status.label(), outcome.commands.len(), outcome.seconds),
        }
        let line = match outcome {
            None => format!("{} {number} started: {first}", spec.agent.name()),
            Some(outcome) => format!("{} {number} {}, {} commands, {:.0} s", spec.agent.name(), outcome.status.label(), outcome.commands.len(), outcome.seconds),
        };
        if !self.parts.events.draws_children() {
            crate::services::interaction_service::show_event(crate::services::interaction_service::Tone::Info, "task", &line);
        }
    }

    /// Gives back the environment, hooks, events and interaction mode the child borrowed.
    /// @param child - the finished child
    fn take_back(&mut self, child: &mut Agent) {
        self.parts.environment = std::mem::replace(&mut child.parts.environment, Box::new(LentEnvironment));
        self.parts.hooks = std::mem::replace(&mut child.parts.hooks, HookRunner::empty());
        self.parts.hooks.agent = None;
        if let Some(events) = self.lent_events.take().and_then(|cell| cell.borrow_mut().take()) {
            self.parts.events = events;
        }
        if child.parts.interaction.mode == crate::models::config::Mode::Yolo {
            self.parts.interaction.mode = crate::models::config::Mode::Yolo;
        }
    }

    /// Adds the child's requests, tokens and cost to the parent's totals, so the parent's limits
    /// count them.
    /// @param outcome - the child's outcome
    fn add_child_stats(&mut self, outcome: &ChildOutcome) {
        self.stats.api_calls += outcome.steps;
        self.stats.input_tokens += outcome.input_tokens;
        self.stats.output_tokens += outcome.output_tokens;
        self.stats.cache_read_tokens += outcome.cache_read_tokens;
        self.stats.instance_cost += outcome.cost;
    }

    /// Builds the parent's tool result for the child and records the child in `info.sub_agents`.
    /// @param spec - the checked call
    /// @param outcome - the child's outcome
    /// @param number - the child's number
    fn child_observation(&mut self, spec: &ChildSpec, outcome: &ChildOutcome, number: u32) -> Observation {
        let agents = &self.parts.config.agents;
        let saved = save_long_report(outcome, agents.report_chars);
        let limit = self.parts.config.environment.output_limit_chars.unwrap_or(10_000).saturating_sub(200).max(1000);
        let text = compose_result(spec.agent, outcome, agents.report_chars, agents.excerpt_chars, &self.parts.cwd, limit, saved.as_deref());
        let changed = changed_files(&outcome.commands);
        self.sub_agents.push(SubAgentRecord { number, agent: spec.agent.name().into(), context: spec.context.name().into(), status: outcome.status.label().into(), steps: outcome.steps, commands: outcome.commands.len(), input_tokens: outcome.input_tokens, output_tokens: outcome.output_tokens, cache_read_tokens: outcome.cache_read_tokens, cost: outcome.cost, seconds: outcome.seconds, journal: outcome.journal.clone(), changed: changed.clone(), result_chars: text.chars().count() });
        Observation { output: text, returncode: if outcome.status == ChildStatus::Done { 0 } else { 1 }, changed, ..Default::default() }
    }

    /// In a child: the message before its last step, sent once, so the child replies with its
    /// report instead of being stopped mid task. A child with the inherited context also gets it
    /// when its prompt reaches the compaction trigger, because compacting would rewrite the
    /// messages it shares with the parent.
    pub(super) fn child_before_call(&mut self) {
        let used = self.stats.api_calls - self.baseline.0;
        let over_window = self.child.as_ref().is_some_and(|role| role.inherited) && self.parts.config.compaction.enabled && {
            let window = self.context_window();
            self.request_estimate() >= crate::services::compaction_service::budget_for(&self.parts.config.compaction, window).trigger
        };
        let Some(role) = self.child.as_mut() else { return };
        if role.last_step_sent || (used + 1 < role.steps && !over_window) {
            return;
        }
        role.last_step_sent = true;
        role.steps = role.steps.min(used + 1);
        self.messages.push(Message::user(LAST_STEP).with_extra(json!({ "interrupt_type": "SubAgentLastStep" })));
    }

    /// In a child on its last step: a reply with tool calls ends the child, and its text is the
    /// report. Returns the step that ends it, or None.
    /// @param content - the reply's text
    /// @param has_actions - true when the reply has tool calls
    pub(super) fn child_last_reply(&self, content: &str, has_actions: bool) -> Option<super::Step> {
        let role = self.child.as_ref()?;
        (role.last_step_sent && has_actions).then(|| super::Step::Exit("LimitsExceeded".into(), content.trim().to_string()))
    }
}

/// Adds the `x-umbra-agent` header, such as `explore 1`, to every request of the child, so a proxy
/// or a server log can tell the sub agent's requests from the main conversation's.
/// @param config - the child's configuration, changed in place
/// @param agent - the agent
/// @param number - the child's number
fn tag_child_requests(config: &mut crate::models::config::UmbraConfig, agent: AgentKind, number: u32) {
    let resolved = crate::services::providers::resolve_model(config, &config.model);
    let Ok((provider, _)) = crate::services::providers::split_model_spec(&resolved) else { return };
    if let Some(settings) = config.providers.get_mut(provider) {
        settings.headers.insert("x-umbra-agent".into(), format!("{} {number}", agent.name()));
    }
}

/// Takes the parent's hooks for a child, marked with the child's number and agent so each of its
/// tool calls says which sub agent made it.
/// @param hooks - the parent's hooks, left empty until they are given back
/// @param number - the child's number
/// @param agent - the agent
fn lend_hooks(hooks: &mut HookRunner, number: u32, agent: AgentKind) -> HookRunner {
    let mut lent = std::mem::replace(hooks, HookRunner::empty());
    lent.agent = Some(json!({ "number": number, "name": agent.name() }));
    lent
}

/// The person's words of the current turn: the task that started it and any message typed while
/// it ran, oldest first.
/// @param messages - the parent's messages
fn person_messages_of_turn(messages: &[Message]) -> String {
    let start = messages.iter().rposition(|m| m.role == Role::User && m.extra.get("user_text").is_some()).unwrap_or(0);
    let mut parts = Vec::new();
    for message in &messages[start..] {
        if message.role != Role::User {
            continue;
        }
        if let Some(text) = message.extra.get("user_text").and_then(Value::as_str) {
            parts.push(text.to_string());
        } else if matches!(message.extra.get("interrupt_type").and_then(Value::as_str), Some("UserMessage") | Some("UserInterruption")) {
            parts.push(message.content.clone());
        }
    }
    parts.join("\n\n")
}

/// The child's trajectory path, from which its journal path follows:
/// `<trajectory name>.agents/<n>.traj.json` beside the parent's trajectory.
/// @param parent - the parent's trajectory path
/// @param number - the child's number
fn child_trajectory_path(parent: &Path, number: u32) -> PathBuf {
    parent.with_extension("agents").join(format!("{number}.traj.json"))
}

/// The child's session record: the parent's, with no plan, so a child never saves a plan.
/// @param parent - the parent's session record
fn child_session(parent: &crate::models::session::SessionInfo) -> crate::models::session::SessionInfo {
    let mut session = parent.clone();
    session.plan = Default::default();
    session
}

/// Reads what the child did from its own messages: the commands with their return codes and
/// changed files, its totals, and its report.
/// @param child - the finished child
/// @param status - its turn status
/// @param submission - its final text
/// @param seconds - how long it ran
fn child_outcome(child: &Agent, status: &str, submission: &str, seconds: f64) -> ChildOutcome {
    let fork_len = child.child.as_ref().map_or(0, |role| role.fork_len);
    let mut status = ChildStatus::from_turn(status);
    if status == ChildStatus::Done && child.child.as_ref().is_some_and(|role| role.last_step_sent) {
        status = ChildStatus::StepLimit;
    }
    let commands = child_commands(&child.messages[fork_len.min(child.messages.len())..]);
    let journal = super::journal_path(&child.parts.trajectory_path).to_string_lossy().replace('\\', "/");
    let report = if submission.trim().is_empty() { last_assistant_text(&child.messages[fork_len.min(child.messages.len())..]) } else { submission.to_string() };
    let stats = &child.stats;
    ChildOutcome { status, report, commands, steps: stats.api_calls, input_tokens: stats.input_tokens, output_tokens: stats.output_tokens, cache_read_tokens: stats.cache_read_tokens, cost: stats.instance_cost, seconds, journal }
}

/// The text of the last assistant message that has some, for a child stopped before it replied.
/// @param messages - the child's own messages
fn last_assistant_text(messages: &[Message]) -> String {
    messages.iter().rev().find(|m| m.role == Role::Assistant && !m.content.trim().is_empty()).map(|m| m.content.clone()).unwrap_or_default()
}

/// The commands of a child's messages, in order, from each tool call and its result.
/// @param messages - the child's own messages
fn child_commands(messages: &[Message]) -> Vec<ChildCommand> {
    let mut commands = Vec::new();
    for (position, message) in messages.iter().enumerate() {
        if message.role != Role::Assistant {
            continue;
        }
        for call in &message.tool_calls {
            let Some(result) = messages[position + 1..].iter().find(|m| m.role == Role::Tool && m.tool_call_id.as_deref() == Some(call.id.as_str())) else { continue };
            commands.push(command_of(call, result));
        }
    }
    commands
}

/// One command of a child: its text, return code and changed files. A successful `edit` counts as
/// a change to its file.
/// @param call - the tool call
/// @param result - its result message
fn command_of(call: &crate::models::message::ToolCall, result: &Message) -> ChildCommand {
    let returncode = result.extra.get("returncode").and_then(Value::as_i64).unwrap_or(0);
    let mut changed: Vec<String> = result.extra.get("changed").and_then(Value::as_array).map(|list| list.iter().filter_map(|v| v.as_str().map(String::from)).collect()).unwrap_or_default();
    let command = match call.name.as_str() {
        "bash" => call.arguments.get("command").and_then(Value::as_str).unwrap_or("").to_string(),
        "edit" => {
            let path = call.arguments.get("path").and_then(Value::as_str).unwrap_or("").to_string();
            if returncode == 0 && changed.is_empty() {
                changed.push(format!("M {path}"));
            }
            format!("edit {path}")
        }
        other => other.to_string(),
    };
    ChildCommand { command, returncode, changed }
}

/// Saves a report longer than the limit beside the child's journal and returns the file's path.
/// @param outcome - the child's outcome
/// @param max - the report limit
fn save_long_report(outcome: &ChildOutcome, max: usize) -> Option<String> {
    if outcome.report.trim().chars().count() <= max || outcome.journal.is_empty() {
        return None;
    }
    let path = PathBuf::from(outcome.journal.replace(".journal.jsonl", ".report.md"));
    std::fs::create_dir_all(path.parent()?).ok()?;
    std::fs::write(&path, &outcome.report).ok()?;
    Some(path.to_string_lossy().replace('\\', "/"))
}
