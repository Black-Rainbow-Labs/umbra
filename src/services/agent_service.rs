//! The agent loop. It follows mini-swe-agent's DefaultAgent: one linear list of messages, a
//! model call per step, the actions run in order and the observations appended. In the reply
//! style (the default) a turn ends when the model replies without a command, as in Claude Code.
//! In the submit style it ends when a command prints COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT.
//! Either way a limit also ends it.

use std::cell::Cell;
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::Result;
use serde_json::{json, Value};

use super::action_parser::{parse_text_reply, parse_tool_actions, parse_tool_reply, Parsed};
use super::agent_events::AgentEvents;
use super::command_service::{handle_line, BuiltinCommand, LineAction};
use super::context_service::RunContext;
use super::session_title_service::{initial_title, request_title, summary_from_compaction};
use super::{usage_service, work_clock};
use super::compaction_service::{apply_mask, budget_for, mark_kept_first, Budget, estimate_history_tokens, estimate_request_tokens, estimate_tools_tokens, find_cut, mask_record, plan_mask, resolve_window, summarizable_tokens, summarize, summary_record, ReportedSize, SummaryInputs};
use super::change_summary_service::{non_ascii_runs, Snapshot};
use super::plan_guard_service;
use super::plan_service::{self, PLAN_MESSAGE_TYPE};
use super::edit_tool_service::{edit_spec, edit_tool, is_edit, run_edit, EDIT_TOOL_NAME};
use super::environment::{submission_from, Environment};
use super::finish_check_service::{is_code_path, FinishCheck};
use super::output_spill_service::{outputs_dir, spill_long_output};
use super::image_service::images_in_text;
use super::interaction_service::{show_assistant, show_event, show_observation, show_reply_text, show_turn_end, show_user_text, Comment, Decision, HumanInput, Interaction, Tone, TurnSummary};
use super::session_service::ResumedSession;
use super::workspace_guard_service::{GuardMode, GuardState, WorkspaceGuard};
use super::task_tool_service::{choose_context, is_task, task_spec, task_tool, NOT_IN_CHILD};
use super::tool_search_service::{describe_found, is_tool_search, max_results, search_tools, should_defer, tool_search_spec, tool_search_tool, BUILTIN_SERVER, TOOL_SEARCH_NAME};
use super::mcp::McpManager;
use super::telemetry;
use super::memory::note_service::Origin;
use super::memory::session::{memory_tool_specs, MemorySession};
use super::prompt_service::{render, render_format_error, render_observation, Templates};
use super::providers::anthropic::RAW_CONTENT_KEY;
use super::providers::{Provider, ProviderError, ReplyKind, ToolSpec};
use crate::models::action::{Action, Observation};
use crate::models::compaction::{CompactionKind, CompactionReason, CompactionRecord};
use crate::models::config::{ActionFormat, Finish, Mode, UmbraConfig};
use crate::models::context::McpTool;
use crate::models::image::ImageData;
use crate::models::message::{Message, Role, ToolCall};
use crate::models::plan::{PlanPhase, PlanStart};
use crate::models::model_response::{ModelResponse, ReplyDelta};
use crate::models::session::{SessionIndexEntry, SessionInfo};
use crate::models::telemetry::Category;
use crate::models::trajectory::{ModelStats, Trajectory, TrajectoryInfo};
use crate::repositories::session_repository::save_index;
use crate::repositories::journal_repository::{continue_journal, journal_is_newest, journal_path, JournalWriter};
use crate::repositories::trajectory_repository::save_trajectory;
use crate::utils::console;
use crate::utils::interrupt;
use crate::utils::paths::absolute_path;
use crate::utils::status_bar::{short_tokens, Phase, StatusInfo};
use crate::ui::live::{self, UiRequest};
use super::hooks::HookRunner;

#[path = "agent_hooks.rs"]
mod agent_hooks;
#[path = "child_agent_service.rs"]
mod child_agent;

/// How a run ended.
#[derive(Debug, Clone)]
pub struct RunResult {
    /// `Submitted`, `LimitsExceeded`, `TimeExceeded`, `RepeatedFormatError`, `ModelError`, `UserQuit` or `Interrupted`.
    pub exit_status: String,
    pub submission: String,
    pub trajectory_path: PathBuf,
    pub stats: ModelStats,
    pub session_id: String,
    /// What the person asked for next with `/clear` or `/resume`, when the run ended for it.
    pub next: Option<NextSession>,
}

/// The session a run hands over to when it ends for `/clear` or `/resume`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NextSession {
    /// A new session with an empty history.
    Clear,
    /// The saved session with this id.
    Resume(String),
    /// A newer Umbra was installed: start it and resume this session.
    Restart,
}

/// How a run starts: a new task, or a saved session with the next task.
pub enum Opening {
    /// `task` is what the model gets; `typed` is what the person typed, such as `/review x` for a
    /// custom command, kept as `user_text`.
    New { task: String, typed: String, images: Vec<ImageData> },
    Resume { session: Box<ResumedSession>, task: String, typed: String, images: Vec<ImageData> },
}

/// The exit status of a run the person ended with Ctrl+C.
pub const INTERRUPTED_STATUS: &str = "Interrupted";

/// The exit status of a turn the model ended by replying without a command. It is a successful
/// ending like `Submitted`, but the answer is already shown, so it is not shown again.
pub const REPLIED_STATUS: &str = "Replied";

/// Returns true for the exit statuses that mean the turn finished its work.
/// @param status - the exit status
pub fn is_success(status: &str) -> bool {
    status == "Submitted" || status == REPLIED_STATUS
}

/// The result given to actions that did not run because the person pressed Ctrl+C.
pub const NOT_RUN_INTERRUPTED: &str = "This action was not executed because the user interrupted the run (Ctrl+C).";

/// What one step decided.
enum Step {
    Continue,
    Exit(String, String),
}

/// Everything a run needs, built by the caller.
pub struct AgentParts {
    pub config: UmbraConfig,
    pub provider: Box<dyn Provider>,
    pub environment: Box<dyn Environment>,
    pub mcp: Arc<McpManager>,
    pub interaction: Interaction,
    /// The custom commands and skills, so a slash command works on every prompt.
    pub context: RunContext,
    /// Variables for the templates: platform, environment, context and config values.
    pub vars: Value,
    pub trajectory_path: PathBuf,
    /// The config section of the trajectory.
    pub config_record: Value,
    /// The working folder, for image paths typed at a prompt.
    pub cwd: PathBuf,
    /// What the trajectory records about the session.
    pub session: SessionInfo,
    /// What the front end is told as the run goes. The terminal passes `NoEvents`.
    pub events: Box<dyn AgentEvents>,
    /// The session's hooks. Empty when none are configured or trusted.
    pub hooks: HookRunner,
    /// Text the front end adds to the end of the system prompt, or empty.
    pub system_append: String,
}

/// How one turn ended: the exit status and the final output.
#[derive(Debug, Clone, PartialEq)]
pub struct TurnEnd {
    /// `Submitted`, `LimitsExceeded`, `TimeExceeded`, `RepeatedFormatError`, `ModelError`, `UserQuit` or `Interrupted`.
    pub status: String,
    pub submission: String,
}

/// The line the model gets after a reply cut at the reply limit (task-2712, E29).
pub const REPLY_LIMIT_TEXT: &str = "Your thinking reached the limit for one reply. Act now: send the next command, or the final answer if you are finished.";

/// A run in progress.
pub struct Agent {
    parts: AgentParts,
    templates: Templates,
    tools: Vec<ToolSpec>,
    /// Every tool the MCP servers offer.
    mcp_tools: Vec<McpTool>,
    /// True when the MCP tools are sent by name only and loaded with `tool_search`.
    deferred: bool,
    /// The deferred tools loaded so far, by full name.
    loaded: BTreeSet<String>,
    messages: Vec<Message>,
    stats: ModelStats,
    format_errors: u32,
    started: Instant,
    exit: (String, String),
    compaction: CompactionState,
    /// The model calls and cost already spent when this run started; the limits count from here.
    baseline: (u32, f64),
    /// The MCP manager's version when the tools were last read.
    mcp_version: u64,
    /// Set by `/clear` or `/resume` at the follow up prompt.
    next: Option<NextSession>,
    /// Set by `/quit` typed while the agent works: the run ends before the next step.
    quit_requested: bool,
    /// Set by `/update` typed while the agent works: the update runs when the turn ends.
    update_after_turn: bool,
    /// The MCP servers whose failure was already printed in the inline view.
    announced_failures: BTreeSet<String>,
    /// The background request for the session's title, after the first turn.
    title_job: Option<std::thread::JoinHandle<Option<(String, String, f64)>>>,
    /// True once the first turn has ended, so the title is asked for once.
    titled: bool,
    /// Asks the model to check its work when it replies right after changing files.
    finish_check: FinishCheck,
    /// Appends each step to the session journal next to the trajectory.
    journal: JournalWriter,
    /// When the session's index entry was last written in this run, None before the first time.
    index_written_at: Option<Instant>,
    /// A hash of the trajectory JSON last written in this run, so an unchanged one is not
    /// written again.
    trajectory_written: Cell<Option<u64>>,
    /// The workspace guard, unless it is off or commands do not run on this machine (task-2712).
    guard: Option<GuardState>,
    /// Maps the shell's directory to a path from the working directory, when
    /// `environment.show_cwd` is on and commands run on this machine (E34).
    dir_paths: Option<WorkspaceGuard>,
    /// Set when a reply was cut at the provider's reply limit: the next request is the resend
    /// (task-2712, E29).
    cut_resend: bool,
    /// True once the current turn has changed a file: a successful `edit`, or a command whose
    /// result lists changed files. Sent to the provider for `reasoning_budget_after_change`.
    changed_in_turn: bool,
    /// How many of the next requests after the short turn check message are sent with thinking
    /// off: none, the first one (E42b), or every one until the turn ends (E42c).
    after_check: AfterCheck,
    /// Memory between sessions, when `[memory] enabled` is on and the store opened.
    memory: Option<MemorySession>,
    /// Why memory is on in the config and has no store: it could not be opened.
    memory_error: Option<String>,
    /// While planning with the guard on: the working directory as the last command left it, for
    /// the changed files check.
    plan_snapshot: Option<Snapshot>,
    /// Hook records waiting for the message they belong to.
    pending_hook_records: Vec<Value>,
    /// Hook context waiting for the next user message, from `session_start` on a resumed session.
    pending_hook_context: Option<String>,
    /// Set when a `user_prompt_submit` hook refused the line that started this turn.
    prompt_refused: Option<String>,
    /// What the hooks decided for the actions of the current reply.
    reply_hooks: Option<agent_hooks::ReplyHooks>,
    /// Set when this agent is a sub agent: its number, agent and limits.
    child: Option<child_agent::ChildRole>,
    /// While a `task` call of a reply runs: the reply's actions and the results of the calls
    /// before it, which a child with the inherited context copies.
    reply_progress: Option<(Vec<Action>, Vec<Observation>)>,
    /// Every sub agent this session ran, for `info.sub_agents`.
    sub_agents: Vec<crate::models::sub_agent::SubAgentRecord>,
    /// The parent's events while a child holds them.
    lent_events: Option<std::rc::Rc<std::cell::RefCell<Option<Box<dyn AgentEvents>>>>>,
}

/// What the agent tracks for compaction.
#[derive(Default)]
struct CompactionState {
    /// The context window, looked up on first use.
    window: Option<u64>,
    /// The size of the last request as the provider reported it. None after a compaction.
    reported: Option<ReportedSize>,
    /// The estimate for the tool definitions, added when there is no reported size.
    tools_tokens: u64,
    records: Vec<CompactionRecord>,
    /// True once the person was told compaction cannot shrink the history, so it is said once.
    stuck_warned: bool,
    /// The request estimate when a threshold summary last failed. No threshold summary is tried
    /// again until the estimate has grown 10% past it, so a failing summary call is not repeated
    /// before every model call.
    summary_failed_at: Option<u64>,
}

impl Agent {
    /// Prepares a run: picks the templates, decides whether the MCP tools are deferred behind
    /// `tool_search` (when their definitions would take a large share of the context window), and
    /// builds the tool list for tool mode.
    /// @param parts - the provider, environment, MCP servers and settings
    pub fn new(mut parts: AgentParts) -> Self {
        let kind = parts.provider.describe()["provider"].as_str().unwrap_or("").to_string();
        parts.config.requirement_check = crate::models::config::resolve_requirement_check(&parts.config.requirement_check, &kind);
        crate::models::config::resolve_compaction(&mut parts.config.compaction, &kind);
        let templates = Templates::resolve(&parts.config.templates, parts.config.action_format, parts.config.finish);
        let mcp_tools = parts.mcp.ready_tools();
        let mcp_version = parts.mcp.version();
        let window = resolve_window(&parts.config.compaction, parts.provider.as_mut());
        let mcp_tokens = estimate_tools_tokens(&tool_specs(&mcp_tools)[1..]);
        let mcp = &parts.config.mcp;
        let deferred = !mcp_tools.is_empty() && parts.config.tools.offers(TOOL_SEARCH_NAME) && should_defer(mcp.defer_tools, mcp_tokens, window, mcp.defer_ratio);
        let compaction = CompactionState { window: Some(window), ..Default::default() };
        let requirements = parts.config.requirement_check == "message";
        let short_turn = parts.config.requirement_check == "short";
        let local_reply = parts.config.finish == Finish::Reply && parts.config.environment.kind == "local";
        let finish_check = if short_turn { FinishCheck::short_turn(local_reply, parts.config.requirement_check_max_requests, parts.config.requirement_check_code_only).with_wording(&parts.config.requirement_check_wording) } else { FinishCheck::new((parts.config.finish_check || requirements) && local_reply, requirements) };
        let journal = JournalWriter::new(journal_path(&parts.trajectory_path));
        let guard = GuardState::from_config(&parts.config.environment, &parts.cwd, parts.environment.is_local(), &crate::utils::paths::umbra_home());
        let dir_paths = (parts.config.environment.show_cwd && parts.environment.is_local()).then(|| WorkspaceGuard::new(&parts.cwd, &[], &crate::utils::paths::umbra_home()));
        if !parts.config.sessions.save {
            // The id's reserved index file is not needed: nothing of this session is written.
            crate::repositories::session_repository::release_unused_id(&parts.session.id);
        }
        let (mut memory, memory_error) = memory_for_session(&parts.config.memory, &parts.cwd, &parts.session);
        if let Some(memory) = memory.as_mut() {
            memory.add_parent_sessions(&parts.session.resumes.iter().map(|r| r.forked_from.clone()).collect::<Vec<_>>());
        }
        let mut agent = Agent { parts, templates, tools: Vec::new(), mcp_tools, deferred, loaded: BTreeSet::new(), messages: Vec::new(), stats: ModelStats::default(), format_errors: 0, started: Instant::now(), exit: (String::new(), String::new()), compaction, baseline: (0, 0.0), mcp_version, next: None, quit_requested: false, update_after_turn: false, announced_failures: BTreeSet::new(), title_job: None, titled: false, finish_check, journal, index_written_at: None, trajectory_written: Cell::new(None), guard, dir_paths, cut_resend: false, changed_in_turn: false, after_check: AfterCheck::None, memory, memory_error, pending_hook_records: Vec::new(), pending_hook_context: None, prompt_refused: None, reply_hooks: None, plan_snapshot: None, child: None, reply_progress: None, sub_agents: Vec::new(), lent_events: None };
        agent.rebuild_tools();
        agent
    }

    /// Builds the tools sent with each request: `bash`, then every MCP tool, or with deferral
    /// `bash`, `tool_search` and only the MCP tools loaded so far. Text mode sends no tools. The
    /// built in tools named in `tools.disabled` are left out.
    fn rebuild_tools(&mut self) {
        if self.child.is_some() {
            return;
        }
        self.tools = if self.parts.config.action_format != ActionFormat::Tools {
            Vec::new()
        } else if self.deferred {
            let loaded: Vec<McpTool> = self.mcp_tools.iter().filter(|t| self.loaded.contains(&t.qualified_name())).cloned().collect();
            let mut specs = tool_specs(&loaded);
            specs.insert(1, tool_search_spec());
            specs
        } else {
            tool_specs(&self.mcp_tools)
        };
        if self.edit_tool_on() {
            self.tools.insert(1, edit_spec(self.parts.config.edit_tool_append_hint));
        }
        if let Some(memory) = self.memory.as_ref().filter(|_| self.parts.config.action_format == ActionFormat::Tools) {
            self.tools.extend(memory_tool_specs(&memory.config));
        }
        if self.task_tool_on() {
            self.tools.push(task_spec(choose_context(&self.parts.config, crate::models::sub_agent::AgentKind::Explore), choose_context(&self.parts.config, crate::models::sub_agent::AgentKind::General), &self.parts.config.agents.tool_wording));
        }
        let claude_reply = self.parts.provider.describe()["provider"] == "anthropic" && self.parts.config.finish == Finish::Reply;
        if let Some(bash) = self.tools.first_mut().filter(|t| t.name == "bash" && claude_reply) {
            bash.description = claude_bash_description(self.parts.environment.describe()["persistent_shell"].as_bool().unwrap_or(false));
        }
        let choice = &self.parts.config.tools;
        self.tools.retain(|tool| choice.offers(&tool.name));
        self.compaction.tools_tokens = estimate_tools_tokens(&self.tools);
    }

    /// Returns true when the `edit` tool is offered: tool mode, the local environment, and the
    /// `edit_tool` setting on, and `tools.disabled` does not name it.
    fn edit_tool_on(&self) -> bool {
        let config = &self.parts.config;
        config.edit_tool && config.tools.offers(EDIT_TOOL_NAME) && config.action_format == ActionFormat::Tools && config.environment.kind == "local"
    }

    /// Reads the tools again when an MCP server became ready, failed or was turned on or off since
    /// the last model call. A server that became ready is announced, and deferral is decided again
    /// for the new set of tools.
    fn refresh_mcp(&mut self) {
        let version = self.parts.mcp.version();
        if version == self.mcp_version || self.child.is_some() {
            return;
        }
        self.mcp_version = version;
        let tools = self.parts.mcp.ready_tools();
        let before: BTreeSet<String> = self.mcp_tools.iter().map(|t| t.server.clone()).collect();
        for (server, _, count) in self.parts.mcp.connected() {
            if !before.contains(&server) && self.parts.interaction.interactive {
                self.notice(Tone::Info, "mcp", &format!("mcp {server} ready, {count} {}", if count == 1 { "tool" } else { "tools" }));
            }
        }
        // The fullscreen view shows failures in its error box; the inline view prints each once.
        if !crate::utils::screen::is_active() && self.parts.interaction.interactive {
            for failure in self.parts.mcp.failures() {
                if self.announced_failures.insert(failure.name.clone()) {
                    show_event(Tone::Warning, "", &format!("MCP server {} was not started: {}", failure.name, failure.error.lines().next().unwrap_or("")));
                }
            }
        }
        let window = self.context_window();
        let mcp = &self.parts.config.mcp;
        let tokens = estimate_tools_tokens(&tool_specs(&tools)[1..]);
        self.deferred = !tools.is_empty() && self.parts.config.tools.offers(TOOL_SEARCH_NAME) && should_defer(mcp.defer_tools, tokens, window, mcp.defer_ratio);
        self.mcp_tools = tools;
        self.rebuild_tools();
        self.compaction.reported = None;
    }

    /// Applies what the fullscreen view asked for since the last step: another model, another
    /// mode, or the end of the session.
    fn apply_ui_requests(&mut self) {
        self.apply_control_requests();
        if !self.parts.interaction.interactive {
            return;
        }
        for request in live::take_requests() {
            match request {
                UiRequest::SetModel(spec) => self.switch_model(&spec),
                UiRequest::SetMode(mode) => self.parts.interaction.mode = mode,
                UiRequest::SetEffort(setting) => self.set_effort(&setting),
                UiRequest::Quit => self.quit_requested = true,
                UiRequest::ApplyConfig(config) => self.apply_config(*config),
            }
        }
    }

    /// Applies the commands `umbra session` sent to this session through its control folder, then
    /// writes the session's state again so `umbra session status` sees the result.
    fn apply_control_requests(&mut self) {
        use super::control_service::ControlRequest;
        let requests = super::control_service::take_requests();
        if requests.is_empty() {
            return;
        }
        for request in requests {
            match request {
                ControlRequest::Model { name } => self.switch_model(&name),
                ControlRequest::Mode { mode } => self.running_command(BuiltinCommand::Mode(Some(mode))),
                ControlRequest::Effort { level } => self.change_effort(&level),
                ControlRequest::Mcp { name, on } => {
                    self.parts.mcp.set_enabled(&name, on);
                    self.notice(Tone::Info, "mcp", &format!("MCP server {name} {} for this session", if on { "on" } else { "off" }));
                }
                ControlRequest::Compact { focus } => {
                    self.compact_by_summary(CompactionReason::Manual, &focus);
                }
                ControlRequest::Quit => self.quit_requested = true,
            }
        }
        self.publish_state();
    }

    /// Writes what the session uses now to its control folder, for `umbra session status`.
    fn publish_state(&self) {
        let mcp = self.parts.mcp.snapshot().into_iter().map(|(name, state)| {
            let word = match state {
                super::mcp::ServerState::Off => "off",
                super::mcp::ServerState::Starting { .. } => "starting",
                super::mcp::ServerState::Ready { .. } => "running",
                super::mcp::ServerState::Failed { .. } => "failed",
            };
            (name, word.to_string())
        }).collect();
        let effort = super::providers::effort::shown_level(&self.parts.config, &self.parts.config.model);
        let state = super::control_service::SessionState { id: self.parts.session.id.clone(), cwd: self.parts.session.cwd.clone(), model: self.parts.config.model.clone(), effort, mode: crate::ui::overlay::pickers::mode_name(self.parts.interaction.mode).to_string(), mcp, ..Default::default() };
        super::control_service::write_state(state);
    }

    /// Applies settings saved in the configuration modal. Settings that take effect in the open
    /// session replace the running ones; settings that apply to the next session keep their
    /// running values. A change to the model or its provider makes a new provider.
    /// @param saved - the config with the saved changes
    fn apply_config(&mut self, saved: UmbraConfig) {
        let old = self.parts.config.clone();
        let mut next = saved;
        next.action_format = old.action_format;
        next.finish = old.finish;
        next.templates = old.templates.clone();
        next.environment = old.environment.clone();
        next.mcp = old.mcp.clone();
        next.tools = old.tools.clone();
        next.mcp_servers = old.mcp_servers.clone();
        next.sources = old.sources.clone();
        next.instructions = old.instructions.clone();
        next.skills = old.skills.clone();
        next.commands = old.commands.clone();
        next.fullscreen = old.fullscreen;
        next.mouse = old.mouse;
        let provider_changed = next.model != old.model || next.effort != old.effort || serde_json::to_value(&next.providers).ok() != serde_json::to_value(&old.providers).ok() || next.models != old.models;
        self.parts.interaction.mode = next.mode;
        console::set_verbose(next.verbose);
        if next.syntax_highlight != old.syntax_highlight {
            crate::ui::highlight::set_enabled(next.syntax_highlight);
            crate::utils::screen::with_transcript(|t| t.forget_layouts());
        }
        let model = next.model.clone();
        self.parts.config = next;
        self.compaction.window = None;
        if provider_changed {
            self.switch_model(&model);
        }
        self.show_status(Phase::Waiting);
    }

    /// Switches to another model from the next model call, after checking it can be used. When
    /// the session's effort level is one the new model does not take, a notice says which level
    /// is sent instead.
    /// @param spec - a model name from `[models]` or a `provider/model` string
    pub fn switch_model(&mut self, spec: &str) {
        let resolved = super::providers::resolve_model(&self.parts.config, spec);
        let checked = super::providers::check_credentials(&self.parts.config, spec).and_then(|_| super::providers::create_provider(&self.parts.config, spec));
        match checked {
            Ok(provider) => {
                self.set_provider(provider, &resolved);
                usage_service::start(&self.parts.config, &resolved);
                let effort = super::providers::effort::shown_level(&self.parts.config, &resolved);
                live::update_header(|h| {
                    h.model = resolved.clone();
                    h.effort = effort.clone();
                });
                self.note_fitted_effort(&resolved, &effort);
            }
            Err(error) => self.notice(Tone::Failure, "model", &format!("could not switch to {spec}: {error:#}")),
        }
    }

    /// A provider for a short request beside the conversation, such as the session title or the
    /// memory notes: the session's model without the session's effort level, so a level set for
    /// the work does not make these requests think longer.
    fn side_provider(&self) -> Result<Box<dyn Provider>> {
        let mut config = self.parts.config.clone();
        config.effort.clear();
        super::providers::create_provider(&config, &config.model)
    }

    /// Keeps an effort setting in the session's config without building the provider, for a front
    /// end that builds the provider itself (ACP).
    /// @param setting - a level, or empty for the provider's own settings
    pub fn set_effort_setting(&mut self, setting: &str) {
        self.parts.config.effort = setting.to_string();
    }

    /// Checks a typed effort level against the model in use and applies it: for `/effort` in the
    /// inline view and `umbra session effort`. A level the model does not take is refused with
    /// the levels it does.
    /// @param text - a level, or `default`
    fn change_effort(&mut self, text: &str) {
        let model = self.parts.config.model.clone();
        let Some((profile, model_id)) = super::providers::effort::profile_for_spec(&self.parts.config, &model) else {
            self.notice(Tone::Warning, "effort", &format!("the model {model} names no provider"));
            return;
        };
        match crate::models::effort::check_for_model(&profile, &model_id, text) {
            Ok(setting) => {
                self.set_effort(&setting);
                let shown = super::providers::effort::shown_level(&self.parts.config, &model);
                self.notice(Tone::Info, "effort", &crate::ui::overlay::pickers::effort_notice(&setting, &shown, profile.wire));
            }
            Err(error) => self.notice(Tone::Warning, "effort", &error),
        }
    }

    /// Keeps an effort setting for the session and builds the provider again with it, so the next
    /// model call sends it. The setting is checked already; nothing is written to a config file.
    /// @param setting - a level, or empty for the provider's own settings
    fn set_effort(&mut self, setting: &str) {
        self.parts.config.effort = setting.to_string();
        let model = self.parts.config.model.clone();
        match super::providers::create_provider(&self.parts.config, &model) {
            Ok(provider) => self.parts.provider = provider,
            Err(error) => self.notice(Tone::Failure, "effort", &format!("the effort was not applied: {error:#}")),
        }
        if let Some(mut config) = live::config() {
            config.effort = setting.to_string();
            live::set_config(config);
        }
        let shown = super::providers::effort::shown_level(&self.parts.config, &model);
        live::update_header(|h| h.effort = shown);
    }

    /// Says which level is sent when the session's effort setting is one the model does not take.
    /// @param model - the model now in use
    /// @param shown - the level its provider sends
    fn note_fitted_effort(&mut self, model: &str, shown: &str) {
        let setting = self.parts.config.effort.clone();
        if setting.is_empty() || setting == shown {
            return;
        }
        let text = if shown.is_empty() { format!("{model} takes no effort level, so effort {setting} is not sent") } else { format!("effort {setting} is {shown} for {model}") };
        self.notice(Tone::Info, "effort", &text);
    }

    /// The levels the model in use takes, for `/effort` with no level in the inline view.
    fn effort_choices_text(&self) -> String {
        let model = self.parts.config.model.clone();
        let Some((profile, model_id)) = super::providers::effort::profile_for_spec(&self.parts.config, &model) else { return format!("the model {model} names no provider") };
        let current = if self.parts.config.effort.is_empty() { "default".to_string() } else { self.parts.config.effort.clone() };
        let mut lines = vec![format!("effort {current}. {model_id} takes:")];
        lines.push(format!("  default  {}", crate::models::effort::describe(profile.wire, "default")));
        for level in profile.levels {
            let mark = if profile.default == Some(*level) { " (the model's default)" } else { "" };
            lines.push(format!("  {level:<8} {}{mark}", crate::models::effort::describe(profile.wire, level)));
        }
        if !profile.known {
            lines.push(format!("Umbra does not know {model_id}; these levels are a guess."));
        }
        lines.push("Type /effort <level>.".into());
        lines.join("\n")
    }

    /// Loads deferred tools by their full names, so their definitions go with every later request.
    /// The size the provider last reported no longer counts the tools, so it is dropped.
    /// @param names - the `mcp__server__tool` names
    /// @param announce - true to say at the terminal which tools were loaded
    fn load_tools(&mut self, names: Vec<String>, announce: bool) {
        if !self.deferred {
            return;
        }
        let new: Vec<String> = names.into_iter().filter(|n| !self.loaded.contains(n) && self.mcp_tools.iter().any(|t| t.qualified_name() == *n)).collect();
        if new.is_empty() {
            return;
        }
        if announce {
            self.notice(Tone::Info, "tools", &format!("loaded {}", new.join(", ")));
        }
        self.loaded.extend(new);
        self.rebuild_tools();
        self.compaction.reported = None;
    }

    /// Runs `tool_search`: finds the deferred tools the query names, loads them, and returns
    /// their definitions for the model to read.
    /// @param arguments - the call's arguments: `query`, and `max_results`
    fn run_tool_search(&mut self, arguments: &Value) -> Observation {
        let query = arguments.get("query").and_then(Value::as_str).unwrap_or("");
        let found = search_tools(query, &self.mcp_tools, max_results(arguments));
        let output = describe_found(&found.iter().map(|&i| &self.mcp_tools[i]).collect::<Vec<_>>(), query);
        let names = found.iter().map(|&i| self.mcp_tools[i].qualified_name()).collect();
        self.load_tools(names, true);
        Observation { output, returncode: if found.is_empty() { 1 } else { 0 }, exception_info: String::new(), ..Default::default() }
    }

    /// The tools a reply may call: every MCP tool, and `tool_search` when tools are deferred.
    /// A deferred tool that was never loaded can still be called; it is loaded when it runs.
    fn callable_tools(&self) -> Vec<McpTool> {
        if let Some(role) = &self.child {
            return role.callable.clone();
        }
        let mut tools = self.mcp_tools.clone();
        if self.deferred {
            tools.push(tool_search_tool());
        }
        if self.edit_tool_on() {
            tools.push(edit_tool());
        }
        if let Some(memory) = &self.memory {
            tools.extend(memory_tool_specs(&memory.config).into_iter().map(|spec| McpTool { server: BUILTIN_SERVER.into(), name: spec.name, description: String::new(), input_schema: json!({}) }));
        }
        if self.task_tool_on() {
            tools.push(task_tool());
        }
        tools.retain(|tool| tool.server != BUILTIN_SERVER || self.parts.config.tools.offers(&tool.name));
        tools
    }

    /// Loads again the deferred tools a resumed session had loaded: the ones its searches found
    /// and the ones it called.
    fn restore_loaded_tools(&mut self) {
        if !self.deferred {
            return;
        }
        let mut names = Vec::new();
        for message in self.messages.iter().filter(|m| m.role == Role::Assistant) {
            let actions: Vec<Action> = serde_json::from_value(message.extra["actions"].clone()).unwrap_or_default();
            for action in actions {
                if let Action::Mcp { server, tool, arguments, .. } = action {
                    if is_tool_search(&server, &tool) {
                        let query = arguments.get("query").and_then(Value::as_str).unwrap_or("");
                        names.extend(search_tools(query, &self.mcp_tools, max_results(&arguments)).into_iter().map(|i| self.mcp_tools[i].qualified_name()));
                    } else {
                        names.push(mcp_name(&server, &tool));
                    }
                }
            }
        }
        self.load_tools(names, false);
    }

    /// Renders the system prompt for a task without running anything, for `umbra prompt`.
    /// @param task - the task text
    pub fn render_prompts(&self, task: &str) -> Result<(String, String)> {
        let vars = self.template_vars(task);
        let mut system = render(&self.templates.system, &vars)?;
        if !self.parts.system_append.trim().is_empty() {
            system = format!("{}\n\n{}", system.trim_end(), self.parts.system_append.trim());
        }
        Ok((system, render(&self.templates.instance, &vars)?))
    }

    /// Runs the task to the end and returns how it ended. The trajectory is saved after every step.
    /// @param opening - a new task, or a saved session and the next task
    pub fn run(&mut self, opening: Opening) -> Result<RunResult> {
        match opening {
            Opening::New { task, typed, images } => {
                self.open_new_typed(&task, &typed, images)?;
                self.plan_if_asked(&typed);
            }
            Opening::Resume { session, task, typed, images } => {
                self.open_resumed(*session);
                self.add_resumed_task(&task, &typed, images);
            }
        }
        self.save();
        super::control_service::open(&self.parts.session.id);
        self.publish_state();
        self.show_status(Phase::Starting);
        // Read the terminal from the start, so a line typed while the first steps run is queued
        // for the next model call rather than left waiting until the run ends.
        if self.parts.interaction.interactive {
            console::start_reading_stdin();
        }
        loop {
            if self.parts.interaction.interactive {
                work_clock::start();
            }
            let end = self.run_turn();
            work_clock::stop();
            self.after_turn(&end);
            self.show_turn_end(&end);
            self.turn_end_hooks();
            if is_success(&end.status) && self.approve_headless_plan() {
                continue;
            }
            if is_success(&end.status) && self.follow_up() {
                continue;
            }
            self.end_turn(&end);
            break;
        }
        self.finish_title_job(true);
        self.save();
        self.save_trajectory_file();
        self.close();
        Ok(RunResult { exit_status: self.exit.0.clone(), submission: self.exit.1.clone(), trajectory_path: self.parts.trajectory_path.clone(), stats: self.stats.clone(), session_id: self.parts.session.id.clone(), next: self.next.clone() })
    }

    /// After a turn: the usage is polled again, and after the first turn of a session in a
    /// terminal a background request asks the model for the session's title and summary.
    /// @param end - how the turn ended
    fn after_turn(&mut self, end: &TurnEnd) {
        usage_service::turn_ended();
        if self.titled || !self.parts.interaction.interactive {
            return;
        }
        self.titled = true;
        if !self.parts.config.sessions.auto_title || !self.parts.session.summary.is_empty() {
            return;
        }
        let prompt = self.messages.iter().find_map(|m| m.extra["user_text"].as_str().map(String::from)).unwrap_or_default();
        let reply = if end.submission.is_empty() { self.messages.iter().rev().find(|m| m.role == Role::Assistant).map(|m| m.content.clone()).unwrap_or_default() } else { end.submission.clone() };
        let Ok(mut provider) = self.side_provider() else { return };
        // The title is a short reply with no reasoning budget or reply limit (E33).
        provider.set_reply_kind(ReplyKind::Summary);
        self.title_job = Some(std::thread::spawn(move || request_title(provider.as_mut(), &prompt, &reply)));
    }

    /// Takes the title request's answer when it has arrived, or waits for it when `wait` is set.
    /// A failed request leaves the title from the first prompt.
    /// @param wait - true to wait for the request to finish
    fn finish_title_job(&mut self, wait: bool) {
        if !self.title_job.as_ref().is_some_and(|job| wait || job.is_finished()) {
            return;
        }
        let Some(job) = self.title_job.take() else { return };
        if let Ok(Some((title, summary, cost))) = job.join() {
            self.parts.session.title = title;
            self.parts.session.summary = summary;
            self.stats.instance_cost += cost;
        }
    }

    /// Starts a new session: renders the system prompt and the first message. The person's own
    /// words are kept in `extra.user_text`, so a front end can show them again later.
    /// @param task - the task text
    /// @param images - the images attached to the task
    pub fn open_new(&mut self, task: &str, images: Vec<ImageData>) -> Result<()> {
        self.open_new_typed(task, task, images)
    }

    /// Starts a new session whose first task was expanded from what the person typed, such as a
    /// custom command. The typed text is kept as `user_text` and names the session.
    /// @param task - the task text the model gets
    /// @param typed - what the person typed
    /// @param images - the images attached to the task
    pub fn open_new_typed(&mut self, task: &str, typed: &str, images: Vec<ImageData>) -> Result<()> {
        let (system, instance) = self.render_prompts(task)?;
        self.messages = vec![Message::system(system)];
        let started = self.session_start_hooks("new");
        let Some(context) = self.hooked_prompt(typed, started) else { return Ok(()) };
        let block = self.memory_block(typed);
        let message = self.with_hook_context(Message::user(instance).with_images(images).with_extra(json!({ "user_text": typed })), context);
        self.push_user_with_block(message, block);
        self.finish_check.start_turn(task);
        self.parts.hooks.start_turn();
        if self.parts.session.title.is_empty() {
            self.parts.session.title = initial_title(typed);
        }
        Ok(())
    }

    /// Continues a saved session from its history and totals.
    /// @param session - the saved session
    pub fn open_resumed(&mut self, session: ResumedSession) {
        // The same session (not a fork) read from its journal continues that journal.
        if session.trajectory_path == self.parts.trajectory_path && journal_is_newest(&self.parts.trajectory_path) {
            if let Some(writer) = continue_journal(&journal_path(&self.parts.trajectory_path)) {
                self.journal = writer;
            }
        }
        if let Some(memory) = self.memory.as_mut() {
            memory.add_parent_sessions(&session.session.resumes.iter().map(|r| r.forked_from.clone()).collect::<Vec<_>>());
            let source = journal_path(&session.trajectory_path);
            memory.index_session(&session.session.id, &source, &session.session.title, session.session.started_at);
        }
        self.messages = session.messages;
        self.stats = session.stats;
        self.compaction.records = session.compactions;
        self.baseline = (self.stats.api_calls, self.stats.instance_cost);
        self.restore_loaded_tools();
        self.pending_hook_context = self.session_start_hooks("resume");
    }

    /// Gives the model its next task, the way a follow up task is given. An exit marker left by
    /// the previous turn is removed first, so the history stays one conversation.
    /// @param task - the task text
    /// @param images - the images attached to it
    pub fn add_task(&mut self, task: &str, images: Vec<ImageData>) {
        self.add_task_typed(task, task, images);
    }

    /// Gives the model its next task, expanded from what the person typed.
    /// @param task - the task text the model gets
    /// @param typed - what the person typed, kept as `user_text`
    /// @param images - the images attached to it
    pub fn add_task_typed(&mut self, task: &str, typed: &str, images: Vec<ImageData>) {
        while self.messages.last().is_some_and(|m| m.role == Role::Exit) {
            self.messages.pop();
        }
        if self.parts.session.title.is_empty() && !typed.trim().is_empty() {
            self.parts.session.title = initial_title(typed);
        }
        let started = self.pending_hook_context.take();
        let Some(context) = self.hooked_prompt(typed, started) else { return };
        let block = self.memory_block(typed);
        let message = self.with_hook_context(new_task_message(task, typed, self.parts.config.finish).with_images(images), context);
        self.push_user_with_block(message, block);
        self.finish_check.start_turn(task);
        self.parts.hooks.start_turn();
        self.changed_in_turn = false;
        self.after_check = AfterCheck::None;
    }

    /// Makes the step, cost and time limits count from now, for a front end that runs one turn
    /// per request.
    pub fn start_turn_limits(&mut self) {
        self.baseline = (self.stats.api_calls, self.stats.instance_cost);
        self.started = Instant::now();
        self.format_errors = 0;
    }

    /// Runs steps until one ends the run, saving after each, and returns how it ended. It does
    /// not ask for a follow up task and does not add the exit marker; `end_turn` does that.
    pub fn run_turn(&mut self) -> TurnEnd {
        loop {
            let ended = match self.step() {
                Ok(Step::Continue) => None,
                Ok(Step::Exit(status, submission)) => Some(TurnEnd { status, submission }),
                Err(error) => Some(TurnEnd { status: "ModelError".into(), submission: format!("{error:#}") }),
            };
            self.save();
            if let Some(end) = ended {
                return end;
            }
        }
    }

    /// Records how a turn ended: the exit marker in the history, then a save. With
    /// `images.keep = "turn"` the images of the turn leave the history here.
    /// @param end - how the turn ended
    pub fn end_turn(&mut self, end: &TurnEnd) {
        self.messages.push(Message::exit(&end.status, &end.submission));
        if self.parts.config.images.only_for_turn() {
            self.messages.iter_mut().for_each(Message::forget_images);
            self.compaction.records.iter_mut().flat_map(|r| r.removed_messages.iter_mut()).for_each(Message::forget_images);
        }
        self.exit = (end.status.clone(), end.submission.clone());
        self.save();
        self.save_trajectory_file();
    }

    /// Prints how a turn ended at the terminal, with the session's steps and cost.
    /// @param end - how the turn ended
    fn show_turn_end(&mut self, end: &TurnEnd) {
        self.show_status(Phase::Waiting);
        show_turn_end(&TurnSummary { status: &end.status, submission: &end.submission });
    }

    /// Stops the environment and the MCP servers, after memory has stored this session.
    /// A session that never got a message, such as an editor session closed before its first
    /// prompt, writes nothing and gives back its reserved id.
    pub fn close(&mut self) {
        if self.messages.is_empty() {
            self.memory = None;
            if self.index_written_at.is_none() {
                crate::repositories::session_repository::release_unused_id(&self.parts.session.id);
            }
        }
        if !self.parts.config.sessions.save {
            crate::repositories::session_repository::release_unused_id(&self.parts.session.id);
        }
        self.close_memory();
        let reason = end_reason(&self.exit.0);
        self.session_end_hooks(reason);
        work_clock::stop();
        super::control_service::close();
        self.parts.environment.close();
        self.parts.mcp.close();
    }

    /// Replaces the model, for a front end that lets the person pick another one.
    /// @param provider - the new model
    /// @param model - its `provider/model` string, recorded in the session
    pub fn set_provider(&mut self, provider: Box<dyn Provider>, model: &str) {
        self.parts.provider = provider;
        self.parts.config.model = model.to_string();
        self.parts.session.model = model.to_string();
        self.compaction.window = None;
        self.compaction.reported = None;
    }

    /// The conversation so far.
    pub fn messages(&self) -> &[Message] {
        &self.messages
    }

    /// Titles the session from the person's words, before the first task opens it, when it has no
    /// title yet. An editor's first prompt holds its own instructions too, so the editor's caller
    /// passes only the person's part.
    /// @param text - the person's words
    pub fn set_initial_title(&mut self, text: &str) {
        if self.parts.session.title.is_empty() {
            self.parts.session.title = initial_title(text);
        }
    }

    /// Records the session's first task, which a listing shows when the session has no title.
    /// @param task - the first task text
    pub fn name_session(&mut self, task: &str) {
        if self.parts.session.task.is_empty() {
            self.parts.session.task = task.chars().take(200).collect();
        }
    }

    /// After a submission, asks the person at the terminal for a follow up task, which continues
    /// the same conversation. `/compact` compacts and asks again. Returns true when there is one.
    fn follow_up(&mut self) -> bool {
        self.show_status(Phase::Waiting);
        if std::mem::take(&mut self.update_after_turn) && self.run_update() {
            return false;
        }
        while let Some(line) = self.parts.interaction.follow_up_task() {
            self.apply_ui_requests();
            let task = match handle_line(&line, &self.parts.context) {
                LineAction::Builtin(BuiltinCommand::Plan(argument)) => match self.plan_command(&argument) {
                    true => return true,
                    false => continue,
                },
                LineAction::SendToModel(task) if self.parts.session.plan.phase == PlanPhase::Ready => {
                    let images = self.typed_images(&line);
                    self.revise_plan(&task, &line, images);
                    return true;
                }
                LineAction::SendToModel(task) => task,
                LineAction::Builtin(command) => match self.idle_command(command) {
                    Some(true) => return false,
                    _ => continue,
                },
            };
            let images = self.typed_images(&line);
            self.add_task_typed(&task, &line, images);
            return true;
        }
        false
    }

    /// Runs a built in command typed at the follow up prompt. Returns Some(true) when the run
    /// ends for it, Some(false) when it was handled. The commands that only open something on
    /// screen are run by the fullscreen view; in the inline view they say so.
    /// @param command - the command
    fn idle_command(&mut self, command: BuiltinCommand) -> Option<bool> {
        match command {
            BuiltinCommand::Compact(focus) => {
                self.compact_by_summary(CompactionReason::Manual, &focus);
            }
            BuiltinCommand::Clear => {
                self.next = Some(NextSession::Clear);
                return Some(true);
            }
            BuiltinCommand::Resume(Some(id)) => {
                self.next = Some(NextSession::Resume(id));
                return Some(true);
            }
            BuiltinCommand::Quit => return Some(true),
            BuiltinCommand::Update => {
                if self.run_update() {
                    return Some(true);
                }
            }
            other => self.running_command(other),
        }
        Some(false)
    }

    /// Installs the newest release with the session saved first. Returns true when it was
    /// installed and the run should end so the new binary starts and resumes this session. A
    /// failure is shown and the session carries on with the old binary.
    fn run_update(&mut self) -> bool {
        self.save();
        self.notice(Tone::Info, "update", "installing the newest Umbra release");
        let result = super::update_service::install(None, &mut |line| show_event(Tone::Info, "·", line));
        match result {
            Ok(version) => {
                self.notice(Tone::Info, "update", &format!("installed {version}; restarting into this session"));
                self.next = Some(NextSession::Restart);
                true
            }
            Err(error) => {
                self.notice(Tone::Failure, "update", &format!("the update was not installed: {error:#}"));
                false
            }
        }
    }

    /// Runs a built in command that works the same while the agent is idle or working: the mode
    /// and the model. Any other command says where it works.
    /// @param command - the command
    fn running_command(&mut self, command: BuiltinCommand) {
        match command {
            BuiltinCommand::Mode(Some(word)) => match crate::ui::overlay::pickers::parse_mode(&word) {
                Some(mode) => {
                    self.parts.interaction.mode = mode;
                    live::update_header(|h| h.mode = word.clone());
                    self.notice(Tone::Info, "mode", &format!("{word} mode"));
                }
                None => self.notice(Tone::Warning, "mode", &format!("unknown mode '{word}'. Use confirm, yolo or human")),
            },
            BuiltinCommand::Model(Some(name)) => self.switch_model(&name),
            BuiltinCommand::Effort(Some(level)) => self.change_effort(&level),
            BuiltinCommand::Effort(None) => {
                let text = self.effort_choices_text();
                self.notice(Tone::Info, "effort", &text);
            }
            BuiltinCommand::Help => self.notice(Tone::Info, "help", &super::command_service::help_text()),
            BuiltinCommand::Hooks => {
                let text = self.parts.hooks.summary();
                self.notice(Tone::Info, "hooks", &text);
            }
            BuiltinCommand::Update => {
                self.update_after_turn = true;
                self.notice(Tone::Info, "update", "Umbra updates and restarts when this turn ends");
            }
            BuiltinCommand::Clear | BuiltinCommand::Resume(_) => self.notice(Tone::Warning, "command", "wait for the agent to finish, or press Ctrl+C, before starting another session"),
            BuiltinCommand::Plan(argument) if argument.is_empty() => self.show_plan(),
            BuiltinCommand::Plan(_) => self.notice(Tone::Warning, "plan", "wait for the agent to finish, or press Ctrl+C, before starting or answering a plan"),
            BuiltinCommand::Remember(text) => {
                let said = self.memory_remember(&text);
                self.notice(Tone::Info, "memory", &said);
            }
            BuiltinCommand::Forget(what) => {
                let said = self.memory.as_ref().map(|m| m.forget(&what)).unwrap_or_else(|| self.memory_off_text());
                self.notice(Tone::Info, "memory", &said);
            }
            other => self.notice(Tone::Info, "command", &format!("{} opens in the fullscreen view", command_name(&other))),
        }
    }

    /// One step: a model call (or a typed command in human mode), then the actions. A Ctrl+C
    /// at any point stops the step and shows the comment prompt.
    fn step(&mut self) -> Result<Step> {
        if interrupt::take() {
            return self.interrupted();
        }
        if self.parts.interaction.interactive {
            work_clock::start();
        }
        if self.child.is_none() {
            self.apply_ui_requests();
            self.publish_state();
            self.finish_title_job(false);
        }
        if self.quit_requested {
            return Ok(Step::Exit("UserQuit".into(), String::new()));
        }
        if let Some(reason) = self.prompt_refused.take() {
            return Ok(Step::Exit("HookBlocked".into(), reason));
        }
        if let Some(reason) = self.hook_end_request() {
            return Ok(Step::Exit("HookEnded".into(), reason));
        }
        if self.parts.interaction.mode == Mode::Human {
            return self.human_step();
        }
        self.add_queued_messages();
        if let Some(exit) = self.check_limits() {
            return Ok(exit);
        }
        self.child_before_call();
        self.compact_if_needed();
        if interrupt::take() {
            return self.interrupted();
        }
        self.refresh_mcp();
        self.stats.api_calls += 1;
        self.show_status(Phase::Thinking);
        let response = match self.call_model() {
            Ok(response) => response,
            Err(_) if interrupt::take() => return self.interrupted(),
            Err(error) => return Err(error),
        };
        self.record_usage(&response);
        self.report_usage();
        if response.finish_reason == "length" && self.parts.provider.reply_limited() {
            return Ok(self.resend_after_cut(&response));
        }
        let mut actions = match self.parse_actions(&response) {
            Ok(Parsed::Actions(actions)) => actions,
            Ok(Parsed::Reply) => return Ok(self.reply_ends_turn(&response)),
            Err(error) => return self.format_error(&response, &error),
        };
        self.format_errors = 0;
        self.messages.push(assistant_message(&response, &actions));
        if let Some(exit) = self.child_last_reply(&response.content, !actions.is_empty()) {
            return Ok(exit);
        }
        show_assistant(self.stats.api_calls, self.stats.instance_cost, &response.content, &actions);
        self.parts.events.reply(&response.content, &actions);
        self.show_status(running_phase(&actions));
        let decision = match self.hooks_before_tools(&mut actions) {
            Some((reply, decisions)) => {
                self.reply_hooks = Some(reply);
                self.confirm_with_hooks(&actions, &decisions)
            }
            None => match self.parts.events.confirm(&actions) {
                Some(decision) => decision,
                None => self.parts.interaction.confirm(&actions),
            },
        };
        match decision {
            Decision::Run => {
                // A confirmation prompt showed the agent as waiting; it is running again.
                self.show_status(running_phase(&actions));
                self.execute_actions(&actions)
            }
            Decision::Reject(reason) => {
                self.push_observations(&actions, &[], Some(&reason))?;
                Ok(Step::Continue)
            }
            Decision::Interrupted => {
                self.push_observations(&actions, &[], Some(NOT_RUN_INTERRUPTED))?;
                self.interrupted()
            }
        }
    }

    /// Adds the lines typed while the agent was working to the conversation, before the next model
    /// call, so a message does not wait for the run to finish (task-2569). `/compact` typed this
    /// way compacts. Nothing happens without a terminal.
    fn add_queued_messages(&mut self) {
        if !self.parts.interaction.interactive || self.child.is_some() {
            return;
        }
        for line in console::take_queued_lines() {
            let text = match handle_line(&line, &self.parts.context) {
                LineAction::SendToModel(text) => text,
                LineAction::Builtin(BuiltinCommand::Compact(focus)) => {
                    self.compact_by_summary(CompactionReason::Manual, &focus);
                    continue;
                }
                LineAction::Builtin(BuiltinCommand::Quit) => {
                    self.quit_requested = true;
                    continue;
                }
                LineAction::Builtin(command) => {
                    self.running_command(command);
                    continue;
                }
            };
            show_queued_message(&line);
            let Some(context) = self.hooked_prompt(&line, None) else {
                self.prompt_refused = None;
                continue;
            };
            let images = self.typed_images(&line);
            let message = self.with_hook_context(queued_message(&text).with_images(images), context);
            self.messages.push(message);
        }
    }

    /// After a Ctrl+C: saves, then asks for a comment the way mini-swe-agent does. The comment
    /// goes to the model as `Interrupted by user: <text>`. With no terminal there is nobody to
    /// ask, so the run ends.
    fn interrupted(&mut self) -> Result<Step> {
        self.save();
        self.save_trajectory_file();
        self.show_status(Phase::Waiting);
        if !self.parts.interaction.interactive || self.child.is_some() {
            return Ok(Step::Exit(INTERRUPTED_STATUS.into(), String::new()));
        }
        loop {
            match self.parts.interaction.comment_prompt() {
                Comment::Quit => return Ok(Step::Exit(INTERRUPTED_STATUS.into(), String::new())),
                Comment::Compact(focus) => {
                    self.compact_by_summary(CompactionReason::Manual, &focus);
                }
                Comment::Text(text) => {
                    let images = self.typed_images(&text);
                    self.messages.push(Message::user(format!("Interrupted by user: {text}")).with_images(images).with_extra(json!({ "interrupt_type": "UserInterruption" })));
                    return Ok(Step::Continue);
                }
            }
        }
    }

    /// Loads the images named in text the person typed, and says what was attached.
    /// @param text - what the person typed
    fn typed_images(&mut self, text: &str) -> Vec<ImageData> {
        let (images, notices) = images_in_text(text, &self.parts.cwd, &self.parts.config.images);
        for notice in notices {
            self.notice(Tone::Warning, "image", &notice);
        }
        for image in &images {
            self.notice(Tone::Info, "image", &format!("attached {} {}", image.source, image.describe()));
        }
        images
    }

    /// Checks the step, cost and wall time limits before a model call. In a terminal the person
    /// may raise the step and cost limits and carry on.
    /// A resumed session counts from where it was resumed.
    fn check_limits(&mut self) -> Option<Step> {
        let config = &self.parts.config;
        let limit = config.wall_time_limit_seconds;
        if limit > 0 && self.started.elapsed().as_secs() >= limit {
            return Some(Step::Exit("TimeExceeded".into(), String::new()));
        }
        let steps_hit = config.step_limit > 0 && self.stats.api_calls - self.baseline.0 >= config.step_limit;
        let cost_hit = config.cost_limit > 0.0 && self.stats.instance_cost - self.baseline.1 >= config.cost_limit;
        if !steps_hit && !cost_hit {
            return None;
        }
        match self.parts.interaction.raise_limits(config.step_limit, config.cost_limit) {
            Some((steps, cost)) => {
                self.parts.config.step_limit = steps;
                self.parts.config.cost_limit = cost;
                self.check_limits()
            }
            None => Some(Step::Exit("LimitsExceeded".into(), String::new())),
        }
    }

    /// Calls the model with the history. When the provider says the request is longer than the
    /// context window, the history is compacted with a summary and the call is made once more.
    fn call_model(&mut self) -> Result<ModelResponse> {
        let kind = telemetry::features::provider_kind(&self.parts.config, &self.parts.config.model);
        telemetry::started(Category::ProviderKind, kind);
        let result = self.call_model_compacting();
        telemetry::used(Category::ProviderKind, kind, result.as_ref().err().and_then(telemetry::features::model_error));
        result.map_err(|e| anyhow::anyhow!("model call failed: {}", e.message))
    }

    /// Calls the model, and when the provider says the request is longer than the context window,
    /// compacts the history with a summary and calls once more.
    fn call_model_compacting(&mut self) -> Result<ModelResponse, ProviderError> {
        match self.call_model_once() {
            Err(error) if error.context_overflow && !error.interrupted && self.parts.config.compaction.enabled => {
                self.notice(Tone::Warning, "compaction", &format!("The model refused the request as too long ({}), so the session is being summarized and the call sent again.", error.message.lines().next().unwrap_or("")));
                if !self.compact_by_summary(CompactionReason::Overflow, "") {
                    return Err(error);
                }
                self.call_model_once()
            }
            other => other,
        }
    }

    /// Calls the model once and keeps the request size it reports, for the next estimate.
    fn call_model_once(&mut self) -> Result<ModelResponse, ProviderError> {
        let sent = self.messages.len();
        let kind = if std::mem::take(&mut self.cut_resend) {
            ReplyKind::ResendAfterCut
        } else if self.after_check != AfterCheck::None {
            if self.after_check == AfterCheck::Once {
                self.after_check = AfterCheck::None;
            }
            ReplyKind::AfterCheck
        } else {
            ReplyKind::Normal
        };
        self.parts.provider.set_reply_kind(kind);
        self.parts.provider.set_files_changed(self.changed_in_turn);
        self.finish_check.count_request();
        let callable = if self.parts.config.action_format == ActionFormat::Tools { self.callable_tools() } else { Vec::new() };
        let shell = self.parts.config.tools.offers("bash");
        let events = &mut self.parts.events;
        events.reply_started();
        let response = self.parts.provider.complete_streaming(&self.messages, &self.tools, &mut |delta| match delta {
            ReplyDelta::ToolCall(call) => {
                if let Some(action) = written_action(call, &callable, shell) {
                    events.action_written(&action);
                }
            }
            piece => events.reply_delta(&piece),
        })?;
        let usage = &response.usage;
        let tokens = usage.input_tokens + usage.cache_read_tokens + usage.cache_write_tokens;
        self.compaction.reported = (tokens > 0).then_some(ReportedSize { tokens, messages: sent });
        Ok(response)
    }

    /// The context window, asked of the config or the provider the first time it is needed.
    fn context_window(&mut self) -> u64 {
        if let Some(window) = self.compaction.window {
            return window;
        }
        let window = resolve_window(&self.parts.config.compaction, self.parts.provider.as_mut());
        self.compaction.window = Some(window);
        window
    }

    /// The estimated size of the next request in tokens.
    fn request_estimate(&self) -> u64 {
        estimate_request_tokens(&self.messages, self.compaction.tools_tokens, self.compaction.reported)
    }

    /// Returns true when the provider is Anthropic. Some defaults were measured only on Claude
    /// models and apply only there, so the local model keeps the behavior its numbers came from.
    fn on_claude(&self) -> bool {
        self.parts.provider.describe()["provider"] == "anthropic"
    }

    /// Before a model call: past the trigger, masks old outputs, and when that would leave the
    /// estimate above the target, replaces the middle of the history with a summary. For a Claude
    /// model, when both passes are needed, the summary runs first, on the history as the last
    /// request sent it, so the summary request reads the prompt cache; masking first would change
    /// the prefix.
    fn compact_if_needed(&mut self) {
        if !self.parts.config.compaction.enabled || self.child.as_ref().is_some_and(|role| role.inherited) {
            return;
        }
        let window = self.context_window();
        let budget = budget_for(&self.parts.config.compaction, window);
        mark_kept_first(&mut self.messages, &budget);
        if self.request_estimate() < budget.trigger {
            return;
        }
        let (_, reclaim) = plan_mask(&self.messages, &budget, self.parts.config.compaction.mask_min_chars);
        if self.on_claude() && self.request_estimate().saturating_sub(reclaim) > budget.target && self.summary_worth_trying(&budget, window) && self.compact_by_summary_noting_failure() {
            return;
        }
        self.compact_by_masking(CompactionReason::Threshold);
        if self.request_estimate() > budget.target && self.summary_worth_trying(&budget, window) {
            self.compact_by_summary_noting_failure();
        }
    }

    /// Returns true when a summary could free enough to be worth a model call and the last failed
    /// summary was not at about the same size.
    /// @param budget - the compaction budget for the window
    /// @param window - the context window in tokens
    fn summary_worth_trying(&mut self, budget: &Budget, window: u64) -> bool {
        // A summary only replaces the conversation history. When the system prompt, the
        // instructions and the tool definitions fill most of the window, the history it could
        // remove is small, and summarizing it before every call costs a model call each time
        // and frees almost nothing (task-2588).
        let removable = summarizable_tokens(&self.messages, budget.keep_recent);
        if removable < budget.min_reclaim {
            self.summary_not_worth_it(removable, window);
            return false;
        }
        let estimate = self.request_estimate();
        !self.compaction.summary_failed_at.is_some_and(|failed| estimate < failed + failed / 10)
    }

    /// Runs the summary pass and remembers the size at which it failed, if it did. Returns true
    /// when it compacted.
    fn compact_by_summary_noting_failure(&mut self) -> bool {
        let estimate = self.request_estimate();
        let compacted = self.compact_by_summary(CompactionReason::Threshold, "");
        if !compacted {
            self.compaction.summary_failed_at = Some(estimate);
        }
        compacted
    }

    /// The tokens compaction can never remove: the system prompt, the first message and the tool
    /// definitions. The character estimate is scaled by how the provider's last reported size
    /// compared with the estimate for the same messages, so it is in the provider's own tokens.
    fn fixed_tokens(&self) -> u64 {
        let tools = self.compaction.tools_tokens;
        let head_end = self.messages.iter().position(|m| m.role == Role::User).map_or(self.messages.len(), |i| i + 1);
        let estimate = estimate_history_tokens(&self.messages[..head_end]) + tools;
        match self.compaction.reported {
            Some(reported) if reported.messages <= self.messages.len() => {
                let estimated_then = estimate_history_tokens(&self.messages[..reported.messages]) + tools;
                if estimated_then == 0 { estimate } else { estimate * reported.tokens / estimated_then }
            }
            _ => estimate,
        }
    }

    /// Says, once until a compaction works again, that the context is past the trigger but a
    /// summary would free too little to be worth a model call, and how big the fixed part is.
    /// @param removable - the tokens a summary could remove
    /// @param window - the context window in tokens
    fn summary_not_worth_it(&mut self, removable: u64, window: u64) {
        if self.compaction.stuck_warned && !console::is_verbose() {
            return;
        }
        self.compaction.stuck_warned = true;
        let used = self.request_estimate();
        let fixed = self.fixed_tokens();
        let percent = |n: u64| n * 100 / window.max(1);
        let text = format!("Context is {}% full ({} of {}), but a summary could only remove {} tokens of conversation, so none was made. The system prompt, instruction files and tool definitions take {} ({}% of the window) and compaction cannot remove them. Start fewer MCP servers (--mcp or mcp.disabled) or use a model with a larger window.", percent(used), short_tokens(used), short_tokens(window), short_tokens(removable), short_tokens(fixed), percent(fixed));
        self.notice(Tone::Warning, "compaction", &text);
    }

    /// Replaces old command outputs with placeholders, when that frees enough tokens to be
    /// worth one prompt cache miss.
    /// @param reason - why the compaction runs
    fn compact_by_masking(&mut self, reason: CompactionReason) {
        let window = self.context_window();
        let budget = budget_for(&self.parts.config.compaction, window);
        let before = self.request_estimate();
        let (indexes, _) = plan_mask(&self.messages, &budget, self.parts.config.compaction.mask_min_chars);
        if indexes.is_empty() || self.pre_compact_hooks(trigger_word(reason)).is_err() {
            return;
        }
        apply_mask(&mut self.messages, &indexes);
        self.compaction.reported = None;
        let after = self.request_estimate();
        self.notice(Tone::Info, "compaction", &format!("compacted: cleared {} old command {} · {} → {} tokens of {}", indexes.len(), if indexes.len() == 1 { "output" } else { "outputs" }, short_tokens(before), short_tokens(after), short_tokens(window)));
        self.compaction.stuck_warned = false;
        self.compaction.records.push(mask_record(reason, self.stats.api_calls, (before, after, window), indexes));
        self.stats.compactions += 1;
        self.post_compact_hooks(trigger_word(reason));
        self.show_status(Phase::Compacting);
    }

    /// Asks the model for a summary of the middle of the history and continues from it. A failed
    /// summary is reported and the history is left as it was. Returns true when it compacted.
    /// @param reason - why the compaction runs
    /// @param focus - what the person asked the summary to focus on, or empty
    fn compact_by_summary(&mut self, reason: CompactionReason, focus: &str) -> bool {
        let window = self.context_window();
        let keep_recent = budget_for(&self.parts.config.compaction, window).keep_recent;
        let before = self.request_estimate();
        if find_cut(&self.messages, keep_recent).is_none() {
            self.nothing_to_summarize(reason, before, window);
            return false;
        }
        let added = match self.pre_compact_hooks(trigger_word(reason)) {
            Ok(added) => added,
            Err(why) => {
                self.notice(Tone::Info, "compaction", &why);
                return false;
            }
        };
        let joined = if added.is_empty() { focus.to_string() } else if focus.is_empty() { added } else { format!("{focus}\n{added}") };
        let focus = joined.as_str();
        self.index_before_compaction();
        self.show_status(Phase::Compacting);
        let vars = self.template_vars("");
        self.parts.provider.set_reply_kind(ReplyKind::Summary);
        let inputs = SummaryInputs { provider: self.parts.provider.as_mut(), tools: &self.tools, vars: &vars, summary_template: &self.templates.compact_summary, resume_template: &self.templates.compact_resume, focus };
        let outcome = match summarize(&self.messages, keep_recent, inputs) {
            Ok(outcome) => outcome,
            Err(error) => {
                self.notice(Tone::Failure, "compaction", &format!("Compaction failed: {error:#}. The history was left as it was."));
                return false;
            }
        };
        self.record_usage(&outcome.response);
        self.messages = outcome.history.clone();
        if let Some(plan) = plan_service::after_compaction(&self.parts.session.plan) {
            self.push_plan_message(plan);
        }
        self.compaction.reported = None;
        let after = self.request_estimate();
        self.parts.session.summary = summary_from_compaction(&outcome.summary);
        self.compaction.summary_failed_at = None;
        self.notice(Tone::Info, "compaction", &format!("compacted: summarized {} {} · {} → {} tokens of {}", outcome.removed.len(), if outcome.removed.len() == 1 { "message" } else { "messages" }, short_tokens(before), short_tokens(after), short_tokens(window)));
        self.compaction.stuck_warned = false;
        self.compaction.records.push(summary_record(reason, self.stats.api_calls, (before, after, window), &outcome));
        self.stats.compactions += 1;
        self.post_compact_hooks(trigger_word(reason));
        self.show_status(Phase::Compacting);
        true
    }

    /// Says why a summary was not made when the history has nothing between the task and the
    /// newest turns. The person asked with `/compact`, so they get an answer. Past the trigger it
    /// is a warning, once until a compaction works again, because the same check runs before every
    /// model call and would otherwise print the same line each time.
    /// @param reason - why the compaction was asked for
    /// @param used - the estimated request size in tokens
    /// @param window - the context window in tokens
    fn nothing_to_summarize(&mut self, reason: CompactionReason, used: u64, window: u64) {
        const WHY: &str = "the history is only the system prompt, the task and the newest turns";
        if reason == CompactionReason::Manual {
            self.notice(Tone::Info, "compaction", &format!("nothing to compact yet: {WHY}"));
            return;
        }
        if self.compaction.stuck_warned && !console::is_verbose() {
            return;
        }
        self.compaction.stuck_warned = true;
        let percent = used * 100 / window.max(1);
        self.notice(Tone::Warning, "compaction", &format!("Context is {percent}% full ({} of {}) and compaction cannot shrink it: {WHY}.", short_tokens(used), short_tokens(window)));
    }

    /// Draws the status bar with the run's current numbers: the size of the next request, the
    /// context window, where compaction starts, and the session's compaction count. Does nothing
    /// when the bar is off, so a run without a terminal never asks the provider for its window.
    /// @param phase - what the agent is doing now
    fn show_status(&mut self, phase: Phase) {
        if !console::status_bar_on() || self.child.is_some() {
            return;
        }
        let window = self.context_window();
        let compaction = &self.parts.config.compaction;
        let trigger = compaction.enabled.then(|| budget_for(compaction, window).trigger);
        let summaries = self.compaction.records.iter().filter(|r| r.kind == CompactionKind::Summary).count() as u32;
        let model = self.parts.provider.model_name().to_string();
        let _ = summaries;
        let info = StatusInfo { phase, model, used: self.request_estimate(), window, trigger, cost: self.stats.instance_cost, work_secs: work_clock::elapsed().as_secs(), ..Default::default() };
        console::update_status(info);
    }

    /// Shows an event at the terminal and tells the front end.
    /// @param tone - how much attention it asks for
    /// @param label - what kind of event it is, such as compaction or image
    /// @param text - what happened
    fn notice(&mut self, tone: Tone, label: &str, text: &str) {
        let marker = match label {
            "compaction" => "↻",
            "image" => "+",
            _ => "·",
        };
        show_event(tone, marker, text);
        self.parts.events.notice(label, text);
    }

    /// Tells the front end the size of the next request, the context window and the cost.
    fn report_usage(&mut self) {
        let window = self.context_window();
        let used = self.request_estimate();
        self.parts.events.usage(used, window, self.stats.instance_cost);
    }

    /// Adds a call's tokens and cost to the totals.
    /// @param response - the model reply
    fn record_usage(&mut self, response: &ModelResponse) {
        self.stats.instance_cost += response.cost;
        self.stats.input_tokens += response.usage.input_tokens + response.usage.cache_read_tokens + response.usage.cache_write_tokens;
        self.stats.output_tokens += response.usage.output_tokens;
        self.stats.cache_read_tokens += response.usage.cache_read_tokens;
        self.stats.reasoning_tokens += response.usage.reasoning_tokens;
    }

    /// Reads the actions out of a reply in the run's action format, or finds that it is a reply
    /// to the person with no command.
    /// @param response - the model reply
    fn parse_actions(&self, response: &ModelResponse) -> Result<Parsed, String> {
        let finish = self.parts.config.finish;
        let tools = self.callable_tools();
        if !self.parts.config.tools.offers("bash") && response.tool_calls.iter().any(|call| call.name == "bash") {
            return Err("Unknown tool 'bash'. This session has no shell.".into());
        }
        match self.parts.config.action_format {
            ActionFormat::Tools => match parse_tool_reply(response, &tools, finish) {
                Ok(Parsed::Reply) if self.parts.config.text_tool_call_check && has_text_tool_call(&response.content) => Err(TEXT_TOOL_CALL_ERROR.into()),
                other => other,
            },
            ActionFormat::Text => parse_text_reply(response, &self.templates.action_regex, &tools, finish),
        }
    }

    /// A reply with no command: it is kept in the history, shown, and ends the turn. The reply
    /// text is the turn's final output.
    /// @param response - the model reply
    fn reply_ends_turn(&mut self, response: &ModelResponse) -> Step {
        self.format_errors = 0;
        self.messages.push(assistant_message(response, &[]));
        show_assistant(self.stats.api_calls, self.stats.instance_cost, &response.content, &[]);
        self.parts.events.reply(&response.content, &[]);
        if self.parts.session.plan.phase == PlanPhase::Planning {
            return self.save_plan(response);
        }
        if self.finish_check.should_ask() {
            self.messages.push(Message::user(self.finish_check.message()).with_extra(json!({ "interrupt_type": "FinishCheck" })));
            self.after_check = after_check_mode(&self.parts.config.requirement_check, &self.parts.config.requirement_check_thinking);
            return Step::Continue;
        }
        if self.child.is_none() && self.stop_hooks_hold_turn(&response.content) {
            return Step::Continue;
        }
        Step::Exit(REPLIED_STATUS.into(), response.content.trim().to_string())
    }

    /// Ends planning: the reply is saved as the plan, the finish check is skipped, and the turn
    /// ends with the plan as its output.
    /// @param response - the reply that ended planning
    fn save_plan(&mut self, response: &ModelResponse) -> Step {
        plan_service::save_plan(&mut self.parts.session.plan, &response.content, &self.parts.trajectory_path);
        self.plan_snapshot = None;
        let file = self.parts.session.plan.file.clone();
        show_event(Tone::Info, "✓", &if file.is_empty() { "plan saved".to_string() } else { format!("plan saved to {file}") });
        self.show_plan_header();
        if self.parts.interaction.interactive {
            self.notice(Tone::Info, "plan", plan_service::READY_HINT);
        }
        Step::Exit(REPLIED_STATUS.into(), response.content.trim().to_string())
    }

    /// Where the session is in plan mode, for a front end.
    pub fn plan_phase(&self) -> PlanPhase {
        self.parts.session.plan.phase
    }

    /// The saved plan, or "".
    pub fn plan_text(&self) -> &str {
        &self.parts.session.plan.text
    }

    /// Starts planning for the task just added, for a front end such as ACP.
    /// @param typed - the request as the person typed it
    pub fn begin_planning(&mut self, typed: &str) {
        self.start_planning(typed);
    }

    /// Sends a correction to the ready plan and plans again, for a front end such as ACP.
    /// @param task - the correction
    /// @param images - the images attached to it
    pub fn correct_plan(&mut self, task: &str, images: Vec<ImageData>) {
        self.revise_plan(task, task, images);
    }

    /// Approves the ready plan, for a front end such as ACP.
    pub fn approve_ready_plan(&mut self) {
        self.approve_plan("", "", Vec::new());
    }

    /// Adds a message from plan mode to the conversation.
    /// @param text - the message
    fn push_plan_message(&mut self, text: String) {
        self.messages.push(Message::user(text).with_extra(json!({ "interrupt_type": PLAN_MESSAGE_TYPE })));
    }

    /// Starts planning when the run was started with `--plan` or `--plan-only`: the planning
    /// message follows the request, and the guard takes its snapshot.
    /// @param typed - the request as the person typed it
    fn plan_if_asked(&mut self, typed: &str) {
        if self.parts.config.plan.start == PlanStart::None {
            return;
        }
        self.start_planning(typed);
    }

    /// Enters planning for a request: the planning message, the guard's snapshot and the header.
    /// @param typed - the request as the person typed it
    fn start_planning(&mut self, typed: &str) {
        let message = plan_service::enter_planning(&mut self.parts.session.plan, typed, &self.parts.config.plan);
        self.push_plan_message(message);
        self.take_plan_snapshot();
        self.show_plan_header();
    }

    /// Takes the snapshot the changed files check compares with, when the guard is on and
    /// commands run on this machine.
    fn take_plan_snapshot(&mut self) {
        if self.parts.config.plan.guard == "enforce" && self.parts.environment.is_local() {
            self.plan_snapshot = plan_guard_service::snapshot(&self.parts.cwd);
        }
    }

    /// Shows `planning` after the mode in the header while the session plans.
    fn show_plan_header(&self) {
        let mode = crate::ui::overlay::pickers::mode_name(self.parts.interaction.mode);
        let text = if self.parts.session.plan.phase == PlanPhase::Planning { format!("{mode} · planning") } else { mode.to_string() };
        live::update_header(|h| h.mode = text.clone());
    }

    /// Runs `/plan` at the prompt between turns. Returns true when a turn starts: a request to
    /// plan, an approval. Showing the plan, naming its file and cancelling return false.
    /// @param argument - what followed `/plan`
    fn plan_command(&mut self, argument: &str) -> bool {
        let ready = self.parts.session.plan.phase == PlanPhase::Ready;
        match argument {
            "" => self.show_plan(),
            "approve" if ready => {
                self.approve_plan("", argument, Vec::new());
                return true;
            }
            "approve" => self.notice(Tone::Warning, "plan", "there is no plan waiting for approval"),
            "cancel" => {
                self.parts.session.plan.phase = PlanPhase::Off;
                self.show_plan_header();
                self.notice(Tone::Info, "plan", "left plan mode; the next message is done without a plan");
            }
            "edit" => {
                let file = self.parts.session.plan.file.clone();
                let said = if file.is_empty() { "there is no plan file yet".to_string() } else { format!("edit {file}; /plan approve takes the edited plan") };
                self.notice(Tone::Info, "plan", &said);
            }
            request => {
                let task = super::context_service::expand_slash_command(request, &self.parts.context);
                self.add_task_typed(&task, request, Vec::new());
                self.start_planning(request);
                return true;
            }
        }
        false
    }

    /// Shows the saved plan, or says there is none.
    fn show_plan(&mut self) {
        let plan = &self.parts.session.plan;
        let text = if plan.text.is_empty() { "there is no plan in this session".to_string() } else { format!("{}\n\n{}", plan.text, if plan.phase == PlanPhase::Ready { plan_service::READY_HINT } else { "" }).trim_end().to_string() };
        self.notice(Tone::Info, "plan", &text);
    }

    /// Sends a correction to the ready plan and plans again.
    /// @param task - the correction the model gets
    /// @param typed - what the person typed
    /// @param images - the images attached to it
    fn revise_plan(&mut self, task: &str, typed: &str, images: Vec<ImageData>) {
        let message = plan_service::revise(&mut self.parts.session.plan);
        self.add_task_typed(task, typed, images);
        self.push_plan_message(message);
        self.take_plan_snapshot();
        self.show_plan_header();
    }

    /// Gives a resumed session its next task. A session whose plan is ready takes the task as the
    /// approval, unless this run was started with `--plan` or `--plan-only`, which plans again
    /// with the task as the correction.
    /// @param task - the task text the model gets
    /// @param typed - what the person typed
    /// @param images - the images attached to it
    fn add_resumed_task(&mut self, task: &str, typed: &str, images: Vec<ImageData>) {
        let ready = self.parts.session.plan.phase == PlanPhase::Ready;
        if ready && self.parts.config.plan.start == PlanStart::None {
            self.approve_plan(task, typed, images);
            return;
        }
        self.add_task_typed(task, typed, images);
        self.plan_if_asked(typed);
    }

    /// Approves the ready plan, taking an edited plan file as the plan, and sends the approval in
    /// the same conversation.
    /// @param task - what the person sent with the approval, or "" for the plain approval
    /// @param typed - what the person typed
    /// @param images - the images attached to it
    fn approve_plan(&mut self, task: &str, typed: &str, images: Vec<ImageData>) {
        plan_service::reload_edited(&mut self.parts.session.plan);
        let message = plan_service::approve(&mut self.parts.session.plan, task);
        self.show_plan_header();
        self.add_task_typed(&message, typed, images);
    }

    /// After a turn that ended planning in a run with no terminal: `--plan` approves the plan and
    /// carries on, and `--plan-only` ends the run. Returns true when the run goes on.
    fn approve_headless_plan(&mut self) -> bool {
        let plan = &self.parts.session.plan;
        if plan.phase != PlanPhase::Ready || self.parts.interaction.interactive || self.parts.config.plan.start != PlanStart::Plan {
            return false;
        }
        self.approve_plan("", "", Vec::new());
        true
    }

    /// In a sub agent: refuses `task`, `recall` and `remember`, and in a read only sub agent the
    /// `edit` tool and bash commands that write. None when the action may run.
    /// @param action - the action
    fn child_refusal(&self, action: &Action) -> Option<Observation> {
        let role = self.child.as_ref()?;
        match action {
            Action::Mcp { server, tool, .. } if is_task(server, tool) || (server == BUILTIN_SERVER && (tool == "recall" || tool == "remember")) => Some(Observation::failed("", NOT_IN_CHILD)),
            Action::Bash { command, .. } if role.agent.read_only() => plan_guard_service::write_form(command).map(|form| Observation::failed("", &format!("Refused: this sub task is read only. `{form}` changes files. Say in your report what should change."))),
            Action::Mcp { server, tool, .. } if role.agent.read_only() && is_edit(server, tool) => Some(Observation::failed("", "Refused: this sub task is read only. The edit tool changes a file. Say in your report what should change.")),
            _ => None,
        }
    }

    /// The plan guard's refusal for an action while planning with `plan.guard = "enforce"`: the
    /// `edit` tool and bash commands that write. None when the action may run.
    /// @param action - the action
    fn plan_refusal(&self, action: &Action) -> Option<Observation> {
        if self.parts.session.plan.phase != PlanPhase::Planning || self.parts.config.plan.guard != "enforce" {
            return None;
        }
        match action {
            Action::Bash { command, .. } => plan_guard_service::bash_refusal(command),
            Action::Mcp { server, tool, .. } if is_edit(server, tool) => Some(plan_guard_service::edit_refusal()),
            _ => None,
        }
    }

    /// While planning with the guard on, reports in the command's output the files the command
    /// changed. They are recorded in the plan state and never restored.
    /// @param observation - the command's result
    fn note_plan_changes(&mut self, observation: &mut Observation) {
        if self.parts.session.plan.phase != PlanPhase::Planning || self.plan_snapshot.is_none() {
            return;
        }
        let changed = plan_guard_service::changed_since(&self.parts.cwd, &mut self.plan_snapshot);
        if changed.is_empty() {
            return;
        }
        observation.output.push_str(&plan_guard_service::changed_note(&changed));
        self.parts.session.plan.changed_while_planning.extend(changed);
    }

    /// A reply cut at the provider's reply limit (task-2712, E29): it is kept in the history with
    /// its reasoning and without its text or tool calls, one line asks the model to act, and the
    /// next request goes out with the normal limit. A cut resend is an ordinary format error.
    /// @param response - the cut reply
    fn resend_after_cut(&mut self, response: &ModelResponse) -> Step {
        let mut cut = response.clone();
        cut.content.clear();
        cut.tool_calls.clear();
        self.messages.push(assistant_message(&cut, &[]));
        self.messages.push(Message::user(REPLY_LIMIT_TEXT).with_extra(json!({ "interrupt_type": "ReplyLimit" })));
        self.cut_resend = true;
        show_event(Tone::Info, "↺", "the reply reached the reply limit; asked the model to act now");
        self.parts.events.reply_dropped("the reply reached the reply limit; asked the model to act now");
        Step::Continue
    }

    /// Tells the model its reply could not be used. As in mini-swe-agent, the bad reply itself is
    /// not kept; the model sees the error as a user message. Too many in a row ends the run.
    /// @param response - the rejected reply
    /// @param error - what was wrong
    fn format_error(&mut self, response: &ModelResponse, error: &str) -> Result<Step> {
        self.format_errors += 1;
        let text = render_format_error(&self.templates.format_error, error, &response.finish_reason, !response.tool_calls.is_empty())?;
        self.show_format_error(response, error);
        self.messages.push(Message::user(text).with_extra(json!({ "interrupt_type": "FormatError", "model_response": response.content, "model_tool_calls": response.tool_calls, "cost": response.cost })));
        let max = self.parts.config.max_consecutive_format_errors;
        if max > 0 && self.format_errors >= max {
            return Ok(Step::Exit("RepeatedFormatError".into(), String::new()));
        }
        Ok(Step::Continue)
    }

    /// Shows a reply that could not be used. Its text is shown like any reply, because it is often
    /// a real answer to the person, followed by one dim line saying it was sent back. Verbose
    /// output shows the whole error as well.
    /// @param response - the rejected reply
    /// @param error - what was wrong
    fn show_format_error(&mut self, response: &ModelResponse, error: &str) {
        show_reply_text(&response.content);
        let max = self.parts.config.max_consecutive_format_errors;
        let count = if max > 0 { format!(" ({} of {max})", self.format_errors) } else { String::new() };
        let detail = if console::is_verbose() { error.to_string() } else { first_sentence(error) };
        show_event(Tone::Info, "↺", &format!("{detail}; asked the model again{count}"));
        self.parts.events.notice("format error", &format!("{error}\n(reply was: {})", response.content.chars().take(500).collect::<String>()));
    }

    /// Runs the actions in order. A command that submits ends the run; the actions after it are
    /// reported to the model as not executed, so every tool call still gets a result. A Ctrl+C
    /// stops the running action, skips the rest the same way, and shows the comment prompt.
    /// @param actions - the parsed actions
    fn execute_actions(&mut self, actions: &[Action]) -> Result<Step> {
        let mut outputs = Vec::new();
        let mut submitted = None;
        let mut reply = self.reply_hooks.take().unwrap_or_default();
        let hooked = !self.parts.hooks.is_empty();
        for (index, action) in actions.iter().enumerate() {
            self.parts.events.action_started(index, action);
            if let Some(denied) = reply.denied.get_mut(index).and_then(Option::take) {
                show_observation(&denied);
                self.parts.events.action_finished(index, action, &denied);
                outputs.push(denied);
                continue;
            }
            let is_bash = matches!(action, Action::Bash { .. });
            let task_call = matches!(action, Action::Mcp { server, tool, .. } if is_task(server, tool));
            let changes_files = is_bash || task_call || matches!(action, Action::Mcp { server, tool, .. } if is_edit(server, tool));
            if task_call {
                self.reply_progress = Some((actions.to_vec(), outputs.clone()));
            }
            if changes_files {
                self.finish_check.before_command(&self.parts.cwd);
            }
            let mut observation = self.execute(action);
            if hooked {
                self.hooks_after_tool(index, action, &mut observation, &mut reply);
                if is_bash {
                    self.check_hook_config_changes();
                }
            }
            if is_bash {
                submitted = submission_from(&observation);
            }
            if changes_files {
                self.finish_check.after_command(&self.parts.cwd);
            }
            if submitted.is_none() || console::is_verbose() {
                show_observation(&observation);
            }
            self.parts.events.action_finished(index, action, &observation);
            outputs.push(observation);
            if submitted.is_some() || interrupt::is_pending() {
                break;
            }
        }
        let interrupted = submitted.is_none() && interrupt::take();
        if hooked {
            self.reply_hooks = Some(reply);
        }
        self.push_observations(actions, &outputs, interrupted.then_some(NOT_RUN_INTERRUPTED))?;
        if interrupted {
            return self.interrupted();
        }
        Ok(match submitted { Some(text) => Step::Exit("Submitted".into(), text), None => Step::Continue })
    }

    /// Runs one action in the environment or on its MCP server.
    /// @param action - the action
    fn execute(&mut self, action: &Action) -> Observation {
        let started_at = now_seconds();
        let clock = Instant::now();
        let tool = telemetry::features::tool(action);
        telemetry::started(Category::Tool, tool);
        let mut observation = self.execute_untimed(action);
        telemetry::used(Category::Tool, tool, telemetry::features::tool_error(action, &observation));
        observation.started_at = Some(started_at);
        observation.duration_ms = Some(clock.elapsed().as_millis() as u64);
        observation
    }

    /// Runs one action without timing it.
    /// @param action - the action
    fn execute_untimed(&mut self, action: &Action) -> Observation {
        if let Some(refusal) = self.plan_refusal(action).or_else(|| self.child_refusal(action)) {
            return refusal;
        }
        match action {
            Action::Bash { command, timeout, .. } => {
                let before = self.shell_cwd();
                let mut observation = self.run_guarded(command, *timeout);
                self.note_plan_changes(&mut observation);
                observation.cwd = self.shell_cwd();
                if observation.cwd != before && self.on_claude() {
                    observation.output.push_str(&self.moved_note(observation.cwd.is_some()));
                }
                observation
            }
            Action::Mcp { server, tool, arguments, .. } if is_tool_search(server, tool) => self.run_tool_search(arguments),
            Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) && self.edit_writes_hook_config(arguments) => Observation::failed("", "This file defines hooks for the running session, and the edit tool does not change it. A person can change it outside the session."),
            Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) => run_edit(&self.parts.cwd, arguments),
            Action::Mcp { server, tool, arguments, .. } if server == BUILTIN_SERVER && (tool == "recall" || tool == "remember") => self.run_memory_tool(tool, arguments),
            Action::Mcp { server, tool, arguments, .. } if is_task(server, tool) => self.run_task_call(arguments),
            Action::Mcp { server, tool, arguments, .. } => {
                let observation = self.parts.mcp.call(server, tool, arguments.clone());
                // A deferred tool called without a search first is loaded now, so the history
                // never names a tool the request does not send.
                self.load_tools(vec![mcp_name(server, tool)], true);
                observation
            }
        }
    }

    /// The shell's directory as a path from the working directory, when `environment.show_cwd` is
    /// on and the shell is in a folder below the working directory (E34).
    fn shell_cwd(&self) -> Option<String> {
        let paths = self.dir_paths.as_ref()?;
        paths.relative_dir(&self.parts.environment.shell_dir()?)
    }

    /// The sentence added to a command's output when the command left the shell in a different
    /// directory than before, with the full path, so the model sees where later commands and
    /// their relative paths start.
    /// @param below_root - true when the shell is now in a folder below the working directory
    fn moved_note(&self, below_root: bool) -> String {
        let dir = self.parts.environment.shell_dir().unwrap_or_default();
        if below_root {
            format!("
[The shell is now in {dir}, not the working directory. Later commands start there, and relative paths in them are relative to it.]")
        } else {
            format!("
[The shell is back in the working directory, {dir}.]")
        }
    }

    /// Runs a bash command unless it names a path outside the working directory and the workspace
    /// guard refuses it. After the command, a shell that ended outside the working directory is
    /// moved back, and the model is told.
    /// @param command - the command text
    /// @param timeout - the timeout the model asked for, if any
    fn run_guarded(&mut self, command: &str, timeout: Option<u64>) -> Observation {
        let Some(guard) = self.guard.as_mut() else { return self.parts.environment.execute_timed(command, timeout) };
        guard.learn_user_paths(&self.messages);
        if let Some(path) = guard.first_hit(command, self.parts.environment.shell_dir().as_deref()) {
            let root = guard.guard.root_display.clone();
            let asked = guard.mode == GuardMode::Ask && self.parts.interaction.allow_outside_path(&path, &root);
            if !asked {
                return self.guard.as_ref().map(|g| g.refusal(&path)).unwrap_or_default();
            }
        }
        let mut observation = self.parts.environment.execute_timed(command, timeout);
        let moved = self.guard.as_ref().and_then(|g| g.moved_out(self.parts.environment.shell_dir().as_deref()));
        if let Some((note, root)) = moved {
            self.parts.environment.set_shell_dir(&root);
            observation.output.push_str(&note);
        }
        observation
    }

    /// Appends one observation message per action. Actions without an output get a "not
    /// executed" result, carrying `reason` when the person rejected them.
    /// @param actions - the actions
    /// @param outputs - the results so far, in order
    /// @param reason - why the actions were not run, if they were rejected
    fn push_observations(&mut self, actions: &[Action], outputs: &[Observation], reason: Option<&str>) -> Result<()> {
        let vars = self.template_vars("");
        for (index, action) in actions.iter().enumerate() {
            let mut observation = match outputs.get(index) {
                Some(observation) if self.parts.config.output_spill => spill_long_output(observation.clone(), &outputs_dir(&self.parts.trajectory_path), self.messages.len() as u32),
                Some(observation) => observation.clone(),
                None if self.reply_hooks.as_ref().is_some_and(|r| r.denied.get(index).is_some_and(Option::is_some)) => self.reply_hooks.as_mut().and_then(|r| r.denied[index].take()).unwrap_or_default(),
                None => {
                    let reason = reason.unwrap_or("action was not executed");
                    self.parts.events.action_not_run(index, action, reason);
                    Observation::failed("", reason)
                }
            };
            note_unseen_text(&mut observation, &self.messages);
            let content = render_observation(&self.templates.observation, &vars, &observation)?;
            let content = if self.parts.config.compact_empty_result { compact_empty(content) } else { content };
            let hook_texts = self.reply_hooks.as_ref().and_then(|r| r.texts.get(index).cloned()).unwrap_or_default();
            let content = match self.hook_text_for(&hook_texts) {
                Some(text) => format!("{content}\n\n{text}"),
                None => content,
            };
            let content = if actions.len() == 1 && repeat_notice_due(&self.messages, action, &observation, self.parts.config.repeat_notice_after) { format!("{content}
{REPEAT_NOTICE}") } else { content };
            let message = match action.tool_call_id() {
                Some(id) => Message::tool(id, content),
                None => Message::user(content),
            };
            let mut extra = json!({ "raw_output": observation.output, "returncode": observation.returncode, "exception_info": observation.exception_info, "timestamp": now_seconds(), "started_at": observation.started_at, "duration_ms": observation.duration_ms });
            if let Some(file) = &observation.output_file {
                extra["output_file"] = json!(file);
            }
            if let Some(path) = &observation.blocked_path {
                extra["blocked_path"] = json!(path);
            }
            if let Some(cwd) = &observation.cwd {
                extra["cwd"] = json!(cwd);
            }
            if !observation.changed.is_empty() {
                extra["changed"] = json!(observation.changed);
            }
            if self.reply_hooks.is_some() {
                self.hook_extra(&mut extra, index, action, &observation);
            }
            if !observation.changed.is_empty() || (is_edit_action(action) && observation.returncode == 0) {
                self.changed_in_turn = true;
            }
            if changes_code(action, &observation) {
                self.finish_check.note_code_change();
            }
            if creates_code(&observation) {
                self.finish_check.note_code_created();
            }
            self.finish_check.note_test_names(&observation.added_test_names);
            self.messages.push(message.with_images(observation.images.clone()).with_extra(extra));
        }
        self.reply_hooks = None;
        Ok(())
    }

    /// Human mode: the person types a command, Umbra runs it, and both go into the history so
    /// the model sees them when it takes over again.
    fn human_step(&mut self) -> Result<Step> {
        let command = match self.parts.interaction.read_human_command() {
            HumanInput::Command(command) => command,
            HumanInput::SwitchMode(mode) => {
                self.parts.interaction.mode = mode;
                return Ok(Step::Continue);
            }
            HumanInput::Quit => return Ok(Step::Exit("UserQuit".into(), String::new())),
            HumanInput::Interrupted => return self.interrupted(),
        };
        let action = Action::Bash { command: command.clone(), tool_call_id: None, timeout: None };
        self.messages.push(Message::user(format!("User command: \n```bash\n{command}\n```")).with_extra(json!({ "actions": [action] })));
        self.show_status(running_phase(std::slice::from_ref(&action)));
        self.parts.events.action_started(0, &action);
        let observation = self.execute(&action);
        show_observation(&observation);
        self.parts.events.action_finished(0, &action, &observation);
        let submitted = submission_from(&observation);
        self.push_observations(&[action], &[observation], None)?;
        Ok(match submitted { Some(text) => Step::Exit("Submitted".into(), text), None => Step::Continue })
    }

    /// The template variables: the caller's variables plus the task, the counters and the format.
    /// @param task - the task text
    fn template_vars(&self, task: &str) -> Value {
        let mut vars = self.parts.vars.clone();
        vars["task"] = json!(task);
        vars["n_model_calls"] = json!(self.stats.api_calls);
        vars["model_cost"] = json!(self.stats.instance_cost);
        vars["elapsed_seconds"] = json!(self.started.elapsed().as_secs());
        vars["action_format"] = json!(self.parts.config.action_format);
        vars["finish"] = json!(self.parts.config.finish);
        vars["edit_tool"] = json!(self.edit_tool_on());
        vars["bash_tool"] = json!(self.parts.config.tools.offers("bash"));
        vars["requirement_check"] = json!(self.parts.config.requirement_check);
        vars["batch_commands"] = json!(self.parts.config.batch_commands && self.parts.config.action_format == ActionFormat::Tools);
        vars["windows_temp_note"] = json!(self.parts.config.windows_temp_note);
        vars["test_failure_note"] = json!(self.parts.config.test_failure_note);
        if self.parts.config.scratch_folder && self.parts.environment.is_local() {
            vars["scratch_folder"] = json!(crate::repositories::scratch_repository::ensure_scratch(&self.parts.trajectory_path));
        }
        // With deferral the prompt lists the tools by name only; their definitions come from
        // tool_search when the model needs them.
        let described: Vec<&McpTool> = if self.deferred { Vec::new() } else { self.mcp_tools.iter().collect() };
        vars["mcp_tools"] = json!(described.iter().map(|t| json!({ "qualified_name": t.qualified_name(), "description": t.description, "input_schema": t.input_schema })).collect::<Vec<_>>());
        vars["deferred_tools"] = json!(if self.deferred { self.mcp_tools.iter().map(McpTool::qualified_name).collect::<Vec<_>>() } else { Vec::new() });
        vars
    }

    /// Saves the step: appends what changed to the session journal. The session's index entry is
    /// written on the first save, so the session can be found and resumed from the start, again
    /// at most every `INDEX_REFRESH` while the turn runs, so a session that is killed or closed
    /// mid turn still lists its model calls and cost, and again with the trajectory JSON by
    /// `save_trajectory_file` when a turn ends, when the run ends and after Ctrl+C. Rewriting the
    /// index on every step cost about 1 KB per step. A failure to write is reported but does not
    /// stop the run. With `sessions.save` off nothing is written.
    fn save(&mut self) {
        if !self.parts.config.sessions.save {
            return;
        }
        let info = self.trajectory_info();
        let messages = saved_messages(&self.messages, self.parts.config.images.only_for_turn());
        if let Err(error) = self.journal.write(&info, &messages) {
            eprintln!("umbra: could not save the session journal: {error:#}");
        }
        if self.child.is_some() {
            return;
        }
        if self.index_written_at.is_none_or(|at| at.elapsed() >= INDEX_REFRESH) {
            self.write_index(info);
            self.index_written_at = Some(Instant::now());
        }
    }

    /// Writes the session's index entry from the info block.
    /// With `sessions.save` off nothing is written.
    /// @param info - the trajectory's info block now
    fn write_index(&self, info: TrajectoryInfo) {
        if !self.parts.config.sessions.save {
            return;
        }
        let session = info.session;
        let trajectory_path = absolute_path(&self.parts.trajectory_path).to_string_lossy().replace('\\', "/");
        let journal = absolute_path(&journal_path(&self.parts.trajectory_path)).to_string_lossy().replace('\\', "/");
        let entry = SessionIndexEntry { id: session.id, trajectory: trajectory_path, journal, cwd: session.cwd, model: session.model, task: session.task, started_at: session.started_at, updated_at: now_seconds(), exit_status: info.exit_status, api_calls: self.stats.api_calls, cost: self.stats.instance_cost, messages: self.messages.len(), title: session.title, summary: session.summary, mcp_off: session.mcp_off, work_seconds: session.work_seconds, started_inside: session.started_inside };
        if let Err(error) = save_index(&entry) {
            eprintln!("umbra: could not save the session index: {error:#}");
        }
    }

    /// Writes the session's index entry and, when a trajectory file was asked for (`-o` or the
    /// `output` setting), the whole trajectory JSON in the format other tools read. Called when a
    /// turn ends, when the run ends and after Ctrl+C. The session journal is the session's store:
    /// it has every step, resume reads it, and `umbra export` writes the trajectory JSON from it.
    /// Rewriting the whole trajectory at every turn end wrote about 3 KB per step of a long
    /// session, more with each turn (task-2643, E17). The trajectory is not written again when
    /// nothing in it changed since the last write.
    fn save_trajectory_file(&self) {
        if self.child.is_some() {
            return;
        }
        let info = self.trajectory_info();
        if self.parts.config.output.is_empty() {
            self.write_index(info);
            return;
        }
        let trajectory = Trajectory { info: info.clone(), messages: saved_messages(&self.messages, self.parts.config.images.only_for_turn()).into_owned(), trajectory_format: "mini-swe-agent-1.1".into() };
        let hash = trajectory_hash(&trajectory);
        if self.trajectory_written.get() != Some(hash) {
            match save_trajectory(&self.parts.trajectory_path, &trajectory) {
                Ok(()) => self.trajectory_written.set(Some(hash)),
                Err(error) => eprintln!("umbra: could not save the trajectory: {error:#}"),
            }
        }
        self.write_index(info);
    }

    /// The trajectory's info block as it is now: totals, config, how the session ended, the
    /// compactions and the session record.
    fn trajectory_info(&self) -> TrajectoryInfo {
        let last = self.messages.iter().rev().find(|m| m.role == Role::Exit);
        let exit_status = last.and_then(|m| m.extra["exit_status"].as_str()).unwrap_or("").to_string();
        let submission = last.map(|m| m.content.clone()).unwrap_or_default();
        let mut session = self.parts.session.clone();
        session.mcp_off = self.parts.mcp.off_names();
        if self.parts.interaction.interactive {
            session.work_seconds = work_clock::elapsed().as_secs_f64();
        }
        let memory = self.memory.as_ref().map(MemorySession::stats_json).unwrap_or(Value::Null);
        TrajectoryInfo { model_stats: self.stats.clone(), config: self.parts.config_record.clone(), umbra_version: env!("CARGO_PKG_VERSION").into(), exit_status, submission, compactions: self.saved_compactions(), session, memory, sub_agents: self.sub_agents.clone() }
    }

    /// The compaction records as they are saved, without images when `images.keep` is `turn`.
    fn saved_compactions(&self) -> Vec<crate::models::compaction::CompactionRecord> {
        let mut records = self.compaction.records.clone();
        if self.parts.config.images.only_for_turn() {
            records.iter_mut().flat_map(|r| r.removed_messages.iter_mut()).for_each(Message::forget_images);
        }
        records
    }

    /// The memory block for a user message, or None when memory is off or found nothing.
    /// @param typed - the person's words
    fn memory_block(&mut self, typed: &str) -> Option<String> {
        let id = self.parts.session.id.clone();
        let messages = &self.messages;
        let memory = self.memory.as_mut()?;
        memory.set_session_id(&id);
        let in_context = |sample: &str| sample.len() >= 24 && messages.iter().any(|m| m.content.contains(sample));
        memory.block_for(typed, &in_context)
    }

    /// Adds a user message with the memory block: appended to its text, or, with
    /// `placement = "separate_message"`, as a user message of its own just before it. Every
    /// earlier message is left as it was, so the prompt cache stays valid.
    /// @param message - the user message
    /// @param block - the memory block, if any
    fn push_user_with_block(&mut self, mut message: Message, block: Option<String>) {
        let Some(block) = block else {
            self.messages.push(message);
            return;
        };
        let separate = self.memory.as_ref().is_some_and(|m| m.config.placement == "separate_message");
        if separate {
            self.messages.push(Message::user(block).with_extra(json!({ "memory_block": true })));
        } else {
            message.content = format!("{}\n\n{block}", message.content);
        }
        self.messages.push(message);
    }

    /// Runs the `recall` or `remember` tool.
    /// @param tool - the tool name
    /// @param arguments - the call's arguments
    fn run_memory_tool(&mut self, tool: &str, arguments: &Value) -> Observation {
        let output = match (self.memory.as_mut(), tool) {
            (Some(memory), "recall") => memory.recall_tool(arguments),
            (Some(memory), _) => memory.remember_tool(arguments),
            (None, _) => self.memory_off_text(),
        };
        Observation { output, returncode: 0, exception_info: String::new(), ..Default::default() }
    }

    /// What a memory command answers when this session has no store: that memory is off, or why
    /// the store could not be opened.
    fn memory_off_text(&self) -> String {
        self.memory_error.as_ref().map(|why| format!("memory is unavailable: {why}")).unwrap_or_else(|| MEMORY_OFF.to_string())
    }

    /// Whether memory is on in the config, whether its store is open, and why it is not, for a
    /// front end that does not show stderr.
    pub fn memory_state(&self) -> Value {
        json!({ "enabled": self.parts.config.memory.enabled, "available": self.memory.is_some(), "reason": self.memory_error })
    }

    /// Writes a note from `/remember`, and says what happened.
    /// @param text - the note
    fn memory_remember(&mut self, text: &str) -> String {
        let Some(memory) = &self.memory else { return self.memory_off_text() };
        match memory.remember(text, &super::memory::note_service::note_kind_of(text), "project", Origin::UserCommand) {
            Ok(id) => format!("saved note {id}"),
            Err(error) => format!("nothing was saved: {error:#}"),
        }
    }

    /// Stores the session in memory before a summary compaction, so the text the summary removes
    /// can still be found.
    fn index_before_compaction(&mut self) {
        if !self.memory.as_ref().is_some_and(|m| m.config.index_before_compaction) {
            return;
        }
        self.save();
        let journal = journal_path(&self.parts.trajectory_path);
        let (id, title, started) = (self.parts.session.id.clone(), self.parts.session.title.clone(), self.parts.session.started_at);
        if let Some(memory) = self.memory.as_mut() {
            memory.index_session(&id, &journal, &title, started);
        }
    }

    /// Stores the session in memory when it ends, and runs the extract pass when it is on. A cancel
    /// that is still set is cleared first: the ACP server sets the session's cancel flag when the
    /// editor closes the session, and the notes call would otherwise fail before it is sent. A
    /// Ctrl+C pressed during the pass still stops it.
    fn close_memory(&mut self) {
        if self.memory.is_none() {
            return;
        }
        crate::utils::interrupt::take();
        self.save();
        let journal = journal_path(&self.parts.trajectory_path);
        let (id, title, started) = (self.parts.session.id.clone(), self.parts.session.title.clone(), self.parts.session.started_at);
        let extract = self.memory.as_ref().is_some_and(|m| m.config.extract == "on_close" && !m.config.notes_only);
        let provider = extract.then(|| self.side_provider().ok()).flatten();
        let Some(memory) = self.memory.as_mut() else { return };
        memory.index_session(&id, &journal, &title, started);
        if let Some(mut provider) = provider {
            provider.set_reply_kind(ReplyKind::Summary);
            memory.extract(provider.as_mut(), &self.messages);
        }
        self.memory = None;
    }
}

/// What a memory command says when memory is off.
const MEMORY_OFF: &str = "memory is off: set [memory] enabled = true to use it";


/// Opens memory for a session. When the store cannot be opened, the session runs with memory off,
/// one line on stderr says why, and the reason is returned. A session that another Umbra session's
/// agent started has memory off too: its messages were written by a model, so it neither reads
/// memory nor is stored in it.
/// @param config - the memory settings
/// @param cwd - the working folder
/// @param session - the session
fn memory_for_session(config: &crate::models::memory::MemoryConfig, cwd: &std::path::Path, session: &SessionInfo) -> (Option<MemorySession>, Option<String>) {
    if !config.enabled {
        return (None, None);
    }
    if !session.started_inside.is_empty() {
        eprintln!("umbra: memory is off for this session: session {} started it from a command", session.started_inside);
        return (None, Some(format!("session {} started this one from a command", session.started_inside)));
    }
    match MemorySession::open(config, cwd, &session.id) {
        Ok(memory) => (Some(memory), None),
        Err(error) => {
            eprintln!("umbra: memory is off for this session: {error:#}");
            (None, Some(format!("{error:#}")))
        }
    }
}

/// The `bash` description sent to a Claude model in the reply style. It says how a call relates
/// to the turn: on Haiku 5.5 the one line description let the model write the words of a request
/// that tell it when to stop into a file, and these sentences fixed that (19 of 20 replays
/// against 3 of 20) without dropping such words when the request marks them as content. The
/// local model keeps the one line description, which its numbers were measured with.
/// @param persistent - true when the shell keeps its folder and variables between commands
fn claude_bash_description(persistent: bool) -> String {
    let shell = if persistent { "The shell keeps its folder and exported variables from one call to the next." } else { "Every call starts a new shell in the working directory." };
    format!("Runs one bash command in the working directory and returns its output and return code. {shell} A command that waits for input or never exits is stopped at the timeout. Each call is one step of your turn. When the request is done, or the user says to stop or wait at some point, reply with no tool call: that ends the turn. Words in a request that tell you how to work or when to end your turn, such as \"then stop\", \"then wait for me\" or \"nothing else\", are instructions to you: do not write them into a file unless the user marks them as content, for example with quotes.")
}

/// The tools offered in tool mode: `bash`, then one tool per MCP tool.
/// @param mcp_tools - the tools from the connected servers
pub fn tool_specs(mcp_tools: &[McpTool]) -> Vec<ToolSpec> {
    let bash = ToolSpec {
        name: "bash".into(),
        description: "Execute a bash command".into(),
        input_schema: json!({ "type": "object", "properties": { "command": { "type": "string", "description": "The bash command to execute" }, "timeout": { "type": "integer", "description": "Seconds to allow the command before it is stopped. Optional; give more for a slow build or test run" } }, "required": ["command"] }),
    };
    let mut specs = vec![bash];
    specs.extend(mcp_tools.iter().map(|t| ToolSpec { name: t.qualified_name(), description: format!("[MCP server {}] {}", t.server, t.description), input_schema: t.input_schema.clone() }));
    specs
}

/// The full `mcp__server__tool` name for an MCP action.
/// @param server - the server name
/// @param tool - the tool name
fn mcp_name(server: &str, tool: &str) -> String {
    McpTool { server: server.into(), name: tool.into(), description: String::new(), input_schema: Value::Null }.qualified_name()
}

/// The action of a tool call that the model has written while the rest of its reply is still coming. `None` for
/// a call that cannot run, which the check of the whole reply tells the model.
/// @param call - the call
/// @param tools - the MCP tools that can be called
/// @param shell - whether the session offers `bash`
fn written_action(call: ToolCall, tools: &[McpTool], shell: bool) -> Option<Action> {
    if call.name == "bash" && !shell {
        return None;
    }
    let reply = ModelResponse { tool_calls: vec![call], ..Default::default() };
    parse_tool_actions(&reply, tools).ok()?.pop()
}

/// Builds the assistant message for the history. For Anthropic the raw content blocks are kept
/// in `extra` and sent back unchanged on the next call.
/// @param response - the model reply
/// @param actions - its parsed actions
fn assistant_message(response: &ModelResponse, actions: &[Action]) -> Message {
    let mut raw = response.raw.clone();
    let blocks = raw.as_object_mut().and_then(|m| m.remove(RAW_CONTENT_KEY)).unwrap_or(Value::Null);
    let mut message = Message::new(Role::Assistant, response.content.clone());
    message.tool_calls = response.tool_calls.clone();
    let mut extra = json!({ "actions": actions, "response": raw, "cost": response.cost, "usage": response.usage, "finish_reason": response.finish_reason, "timestamp": now_seconds() });
    if !blocks.is_null() {
        extra[RAW_CONTENT_KEY] = blocks;
    }
    if !response.timing.is_null() {
        extra["timing"] = response.timing.clone();
    }
    message.with_extra(extra)
}

/// The message that gives the model a line typed while it was working.
/// @param text - what the person typed
fn queued_message(text: &str) -> Message {
    Message::user(format!("The user sent this message while you were working: {text}")).with_extra(json!({ "interrupt_type": "UserMessage" }))
}

/// Shows that a typed message was picked up, so the person can see the agent has it.
/// @param text - what the person typed
fn show_queued_message(text: &str) {
    if console::is_quiet() {
        return;
    }
    show_user_text("›", text);
}

/// The message that gives the model a follow up task, or the next task of a resumed session. In
/// the reply style it is the person's words as they typed them, the next message of a
/// conversation; the submit style keeps mini-swe-agent's "new task" framing. The person's own
/// words are kept in `extra.user_text` either way.
/// @param task - the task text
/// @param finish - how a turn ends
fn new_task_message(task: &str, typed: &str, finish: Finish) -> Message {
    let content = match finish {
        Finish::Reply => task.to_string(),
        Finish::Submit => format!("The user added a new task: {task}"),
    };
    Message::user(content).with_extra(json!({ "interrupt_type": "UserNewTask", "user_text": typed }))
}

/// The name of a built in command, as typed.
/// @param command - the command
fn command_name(command: &BuiltinCommand) -> &'static str {
    match command {
        BuiltinCommand::Config => "/config",
        BuiltinCommand::Model(_) => "/model",
        BuiltinCommand::Mcp => "/mcp",
        BuiltinCommand::Hooks => "/hooks",
        BuiltinCommand::Mode(_) => "/mode",
        BuiltinCommand::Effort(_) => "/effort",
        BuiltinCommand::Clear => "/clear",
        BuiltinCommand::Compact(_) => "/compact",
        BuiltinCommand::Plan(_) => "/plan",
        BuiltinCommand::Resume(_) => "/resume",
        BuiltinCommand::Skills => "/skills",
        BuiltinCommand::Help => "/help",
        BuiltinCommand::Update => "/update",
        BuiltinCommand::Remember(_) => "/remember",
        BuiltinCommand::Forget(_) => "/forget",
        BuiltinCommand::Quit => "/quit",
    }
}

/// The first sentence of an error, without its final full stop and starting lowercase, for a
/// one line note.
/// @param error - the error text
fn first_sentence(error: &str) -> String {
    let line = error.lines().next().unwrap_or("").trim();
    let sentence = line.split(". ").next().unwrap_or(line).trim_end_matches('.');
    let mut chars = sentence.chars();
    match chars.next() {
        Some(first) => first.to_lowercase().chain(chars).collect(),
        None => "the reply could not be used".into(),
    }
}

/// The status bar phase for a set of actions: the program a command starts, or the MCP tool,
/// and how many more actions follow.
/// @param actions - the actions about to run
fn running_phase(actions: &[Action]) -> Phase {
    let Some(first) = actions.first() else { return Phase::Running(String::new()) };
    let name = match first {
        Action::Bash { command, .. } => command.split_whitespace().next().unwrap_or("").rsplit(['/', '\\']).next().unwrap_or("").to_string(),
        Action::Mcp { server, tool, .. } => format!("{server}.{tool}"),
    };
    let name: String = name.chars().take(32).collect();
    let more = if actions.len() > 1 { format!(" +{}", actions.len() - 1) } else { String::new() };
    Phase::Running(format!("{name}{more}"))
}

/// The `trigger` a compaction hook gets.
/// @param reason - why the compaction runs
fn trigger_word(reason: CompactionReason) -> &'static str {
    match reason {
        CompactionReason::Manual => "manual",
        CompactionReason::Overflow => "overflow",
        CompactionReason::Threshold => "auto",
    }
}

/// The `reason` a `session_end` hook gets for how the run ended.
/// @param status - the run's exit status
fn end_reason(status: &str) -> &'static str {
    match status {
        "Interrupted" | "UserQuit" => "interrupt",
        "LimitsExceeded" | "TimeExceeded" => "limit",
        "ModelError" | "RepeatedFormatError" => "error",
        _ => "exit",
    }
}

/// Seconds since the Unix epoch, as a float.
pub fn now_seconds() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

/// The longest a running session's index entry goes without being written again while steps are
/// saved.
const INDEX_REFRESH: Duration = Duration::from_secs(30);

/// The history as it is written to disk: without its images when they are not to be kept.
/// @param messages - the history
/// @param forget - leave the images out
fn saved_messages(messages: &[Message], forget: bool) -> std::borrow::Cow<'_, [Message]> {
    let holds = |m: &Message| !m.images.is_empty() || m.extra.get("masked_images").is_some();
    if !forget || !messages.iter().any(holds) {
        return messages.into();
    }
    let mut saved = messages.to_vec();
    saved.iter_mut().for_each(Message::forget_images);
    saved.into()
}

/// A hash of a trajectory's JSON, to tell whether it changed since it was last written.
/// @param trajectory - the trajectory
fn trajectory_hash(trajectory: &Trajectory) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    serde_json::to_string(trajectory).unwrap_or_default().hash(&mut hasher);
    hasher.finish()
}

/// True for a call to the built in `edit` tool.
/// @param action - the action
fn is_edit_action(action: &Action) -> bool {
    matches!(action, Action::Mcp { server, tool, .. } if is_edit(server, tool))
}

/// The line added to a command result after the same short command in several replies in a row (E50).
const REPEAT_NOTICE: &str = "If the next commands do not depend on each other's output, send them as several tool calls in one reply.";

/// The longest output a result may have and still count toward the repeat notice.
const REPEAT_NOTICE_MAX_OUTPUT: usize = 200;

/// True when the repeat notice goes on this result (task-2766, E50): this reply and the `after` minus
/// 1 replies before it in the turn each hold exactly one `bash` call, the commands are equal once
/// every run of digits is replaced, every one of those results has return code 0 and at most 200
/// characters of output, and no result of the turn has the notice yet. It reads only the history,
/// so a resumed session builds the same text. `after` 0 turns it off.
/// @param messages - the history, ending with the reply whose result this is
/// @param action - the reply's one action
/// @param observation - its result
/// @param after - how many replies in a row the notice needs
fn repeat_notice_due(messages: &[Message], action: &Action, observation: &Observation, after: usize) -> bool {
    let Action::Bash { command, .. } = action else { return false };
    if after == 0 || !short_success(observation.returncode, &observation.output) {
        return false;
    }
    let form = digit_free(command);
    let mut replies = 0;
    for (index, message) in messages.iter().enumerate().rev() {
        match message.role {
            Role::User if message.extra["interrupt_type"].is_null() => break,
            Role::Tool if message.content.ends_with(REPEAT_NOTICE) => return false,
            Role::Assistant if replies < after => {
                let [call] = message.tool_calls.as_slice() else { return false };
                if call.name != "bash" || digit_free(call.arguments["command"].as_str().unwrap_or("")) != form {
                    return false;
                }
                let result = messages.get(index + 1);
                if replies > 0 && !result.is_some_and(|r| r.role == Role::Tool && short_success(r.extra["returncode"].as_i64().unwrap_or(-1) as i32, r.extra["raw_output"].as_str().unwrap_or(""))) {
                    return false;
                }
                replies += 1;
            }
            _ => {}
        }
    }
    replies == after
}

/// True for a result with return code 0 and at most `REPEAT_NOTICE_MAX_OUTPUT` characters of output.
/// @param returncode - the return code
/// @param output - the output
fn short_success(returncode: i32, output: &str) -> bool {
    returncode == 0 && output.chars().count() <= REPEAT_NOTICE_MAX_OUTPUT
}

/// A command with every run of digits replaced by `N`, so `echo step 3` and `echo step 14` match.
/// @param command - the command
fn digit_free(command: &str) -> String {
    let mut out = String::new();
    let mut in_digits = false;
    for ch in command.chars() {
        if !ch.is_ascii_digit() {
            out.push(ch);
        } else if !in_digits {
            out.push('N');
        }
        in_digits = ch.is_ascii_digit();
    }
    out
}

/// The format error for a reply whose text holds a tool call written out as markup.
const TEXT_TOOL_CALL_ERROR: &str = "Your reply has a tool call written as text (<tool_call>), so nothing ran. Send the call again as a tool call.";

/// True when a reply's text holds tool call markup of the `<tool_call>` and `<function=...>`
/// kind, which the server did not turn into a tool call (task-2766, E49).
/// @param content - the reply text
fn has_text_tool_call(content: &str) -> bool {
    content.contains("<tool_call>") && content.contains("<function=")
}

/// The shortest form of a result that holds only return code 0 and empty output (E44b): the
/// rendered result with its line breaks and indentation removed. Any other result is unchanged.
/// @param content - the rendered result
fn compact_empty(content: String) -> String {
    let bare: String = content.chars().filter(|c| !c.is_whitespace()).collect();
    if bare == r#"{"returncode":0,"output":""}"# { r#"{"returncode": 0, "output": ""}"#.to_string() } else { content }
}

/// True when an action changed a source code file: a successful `edit` of one, or a command whose
/// change list names one (E42d).
/// @param action - the action
/// @param observation - its result
fn changes_code(action: &Action, observation: &Observation) -> bool {
    let edited = match action {
        Action::Mcp { server, tool, arguments, .. } if is_edit(server, tool) && observation.returncode == 0 => arguments.get("path").and_then(Value::as_str).is_some_and(is_code_path),
        _ => false,
    };
    edited || observation.changed.iter().any(|entry| entry.get(2..).map(|rest| rest.split(": ").next().unwrap_or(rest)).is_some_and(is_code_path))
}

/// True when a command's changed file list has a new source code file (`A path`), for
/// `requirement_check_wording = "count_new"` (E52b).
/// @param observation - the command's result
fn creates_code(observation: &Observation) -> bool {
    observation.changed.iter().any(|entry| entry.strip_prefix("A ").is_some_and(|rest| is_code_path(rest.split(": ").next().unwrap_or(rest).trim())))
}

/// Which replies after the short turn check message are sent with thinking off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AfterCheck {
    None,
    /// The reply right after the message (`requirement_check_thinking = "first_off"`).
    Once,
    /// Every reply until the turn ends (`requirement_check_thinking = "off"`).
    Turn,
}

/// Picks how the replies after the requirement check message think, from the settings.
/// @param check - the `requirement_check` setting
/// @param thinking - the `requirement_check_thinking` setting: `on`, `first_off` or `off`
fn after_check_mode(check: &str, thinking: &str) -> AfterCheck {
    match (check, thinking) {
        ("short", "first_off") => AfterCheck::Once,
        ("short", "off") => AfterCheck::Turn,
        _ => AfterCheck::None,
    }
}

/// Adds to a changed file's entry each new non ASCII run the command wrote that the session has
/// never shown: not in any message from the person and not in any tool result so far (E38). The
/// entry names the run's code points as read from the file, and the closest run in the person's
/// messages with its code points (E38b), so a miscopied character can be checked against the task.
/// @param observation - the command's result, with the runs the environment found
/// @param messages - the conversation before this result
fn note_unseen_text(observation: &mut Observation, messages: &[Message]) {
    if observation.new_text.is_empty() {
        return;
    }
    let shown: Vec<&str> = messages.iter().filter(|m| matches!(m.role, Role::User | Role::Tool)).flat_map(|m| [m.content.as_str(), m.extra.get("raw_output").and_then(Value::as_str).unwrap_or("")]).collect();
    let asked: Vec<String> = messages.iter().filter(|m| m.role == Role::User).flat_map(|m| non_ascii_runs(&m.content)).collect();
    for (index, run) in std::mem::take(&mut observation.new_text) {
        if shown.iter().any(|text| text.contains(&run)) {
            continue;
        }
        if let Some(entry) = observation.changed.get_mut(index) {
            entry.push_str(&format!("; the file's bytes have new text \"{run}\" ({}), which appears nowhere in the task, the file before or any output so far", code_points(&run)));
            if let Some(near) = closest_run(&run, &asked) {
                entry.push_str(&format!("; the closest text in the task is \"{near}\" ({})", code_points(near)));
            }
        }
    }
}

/// Writes a text's characters as code points, such as "U+8A00 U+8A9E".
/// @param text - the text
fn code_points(text: &str) -> String {
    text.chars().map(|c| format!("U+{:04X}", c as u32)).collect::<Vec<_>>().join(" ")
}

/// Returns the run from the task that shares the most characters with a written run, when it
/// shares at least half of them and is no more than one character longer or shorter.
/// @param run - the run the command wrote
/// @param asked - the non ASCII runs of the person's messages
fn closest_run<'a>(run: &str, asked: &'a [String]) -> Option<&'a str> {
    let length = run.chars().count();
    let shared = |other: &str| {
        let mut left: Vec<char> = other.chars().collect();
        run.chars().filter(|c| left.iter().position(|o| o == c).map(|i| left.swap_remove(i)).is_some()).count()
    };
    asked.iter().filter(|other| other.chars().count().abs_diff(length) <= 1).map(|other| (shared(other), other)).filter(|(count, _)| 2 * count >= length).max_by_key(|(count, _)| *count).map(|(_, other)| other.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_replies_after_the_short_turn_check_think_as_the_setting_says() {
        assert_eq!(after_check_mode("short", "first_off"), AfterCheck::Once);
        assert_eq!(crate::models::config::resolve_requirement_check("auto", "anthropic"), "off");
        assert_eq!(crate::models::config::resolve_requirement_check("auto", "openai"), "short");
        assert_eq!(crate::models::config::resolve_requirement_check("short", "anthropic"), "short", "a value the user set wins");
        let mut claude = crate::models::config::CompactionConfig::default();
        crate::models::config::resolve_compaction(&mut claude, "anthropic");
        assert_eq!((claude.keep_first_ratio, claude.protect_recent_ratio), (Some(0.28), Some(0.1)));
        let mut local = crate::models::config::CompactionConfig::default();
        crate::models::config::resolve_compaction(&mut local, "openai");
        assert_eq!((local.keep_first_ratio, local.protect_recent_ratio), (Some(0.0), Some(0.2)));
        let mut set = crate::models::config::CompactionConfig { protect_recent_ratio: Some(0.3), ..Default::default() };
        crate::models::config::resolve_compaction(&mut set, "anthropic");
        assert_eq!(set.protect_recent_ratio, Some(0.3), "a value the user set wins");
        let mut env = crate::models::config::EnvironmentConfig::default();
        crate::models::config::resolve_output_limit(&mut env, "anthropic");
        assert_eq!(env.output_limit_chars, Some(20_000));
        let mut env = crate::models::config::EnvironmentConfig::default();
        crate::models::config::resolve_output_limit(&mut env, "openai");
        assert_eq!(env.output_limit_chars, Some(10_000));
        assert_eq!(after_check_mode("short", "off"), AfterCheck::Turn);
        assert_eq!(after_check_mode("short", "on"), AfterCheck::None);
        assert_eq!(after_check_mode("message", "off"), AfterCheck::None, "only the short turn check turns thinking off");
    }

    #[test]
    fn commands_that_differ_only_in_their_numbers_have_the_same_digit_free_form() {
        assert_eq!(digit_free("echo step 7 >> log.txt"), digit_free("echo step 143 >> log.txt"));
        assert_eq!(digit_free("sed -n 10,20p a.txt"), "sed -n N,Np a.txt");
        assert_ne!(digit_free("echo a >> log.txt"), digit_free("echo b >> log.txt"));
    }

    #[test]
    fn only_reply_text_with_both_tool_call_tags_counts_as_a_text_tool_call() {
        assert!(has_text_tool_call("Fixing both:

<tool_call>
<function=edit>>
<parameter=path>
x.py
</parameter>"));
        assert!(!has_text_tool_call("The model may write <tool_call> in a sentence."));
        assert!(!has_text_tool_call("Done, both tests pass."));
    }

    #[test]
    fn only_an_empty_successful_result_is_sent_in_its_short_form() {
        assert_eq!(compact_empty("{\r\n  \"returncode\": 0,\r\n  \"output\": \"\"\r\n}".into()), r#"{"returncode": 0, "output": ""}"#);
        let changed = "{\r\n  \"returncode\": 0,\r\n  \"output\": \"\",\r\n  \"changed\": [\"A x\"]\r\n}";
        assert_eq!(compact_empty(changed.into()), changed);
        let failed = "{\n  \"returncode\": 1,\n  \"output\": \"\"\n}";
        assert_eq!(compact_empty(failed.into()), failed);
    }
}
