//! Sub agents: the `[agents]` settings and the plain data of one `task` call.
//!
//! A sub agent (a child) runs one task the model asked for in a second conversation and returns
//! only its report. The setting `agents.enabled` is off by default, so a session that never offers
//! the `task` tool sends the same requests as before.

use serde::{Deserialize, Serialize};

/// The `[agents]` table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AgentsConfig {
    /// Offer the `task` tool.
    pub enabled: bool,
    /// The context a child starts with: `auto` (chosen from the provider), `inherit` or `fresh`.
    pub context: String,
    /// The most characters of a child's report kept in the result.
    pub report_chars: usize,
    /// The most characters of file lines copied for the places a report cites. 0 copies none.
    pub excerpt_chars: usize,
    /// A child with a fresh context gets the person's messages of this turn as background.
    pub brief_request: bool,
    /// A child with a fresh context is told to read only what the task needs and to pull out the lines that matter with shell commands.
    pub brief_read_less: bool,
    /// The description of the `task` tool: `default`, `use_list` (a list of when to use it) or `self_list` (a list of when to do the work yourself) or `short` (the first sentence alone).
    pub tool_wording: String,
    /// Where a child with the inherited context reads its directive: `result` (the result of its own `task` call) or `message` (a user message after a short result).
    pub directive_place: String,
    /// The read only agent.
    pub explore: AgentLimits,
    /// The agent that may change files.
    pub general: AgentLimits,
}

/// The limits of one agent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AgentLimits {
    /// The most model requests the child makes.
    pub steps: u32,
}

impl Default for AgentLimits {
    /// 20 steps, the limit of the read only agent.
    fn default() -> Self {
        AgentLimits { steps: 20 }
    }
}

impl Default for AgentsConfig {
    /// The tool off, the context chosen from the provider, and the limits of the design.
    fn default() -> Self {
        AgentsConfig { enabled: false, context: "auto".into(), report_chars: 2400, excerpt_chars: 6000, brief_request: true, brief_read_less: false, tool_wording: "default".into(), directive_place: "result".into(), explore: AgentLimits { steps: 20 }, general: AgentLimits { steps: 40 } }
    }
}

/// The values of `agents.context`.
pub const CONTEXT_CHOICES: &[&str] = &["auto", "inherit", "fresh"];

/// The values of `agents.tool_wording`.
pub const TOOL_WORDINGS: &[&str] = &["default", "use_list", "self_list", "short"];

/// The values of `agents.directive_place`.
pub const DIRECTIVE_PLACES: &[&str] = &["result", "message"];

/// The values of `providers.<name>.cache_keeps`.
pub const CACHE_KEEPS: &[&str] = &["one", "many"];

/// The two built in agents.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentKind {
    /// Reads and searches, changes nothing.
    Explore,
    /// May change files.
    General,
}

impl AgentKind {
    /// The name the model uses.
    pub fn name(self) -> &'static str {
        match self {
            AgentKind::Explore => "explore",
            AgentKind::General => "general",
        }
    }

    /// Returns the agent with this name, if there is one.
    /// @param name - the name from the tool call
    pub fn from_name(name: &str) -> Option<AgentKind> {
        match name {
            "explore" => Some(AgentKind::Explore),
            "general" => Some(AgentKind::General),
            _ => None,
        }
    }

    /// True for the agent that may not change files.
    pub fn read_only(self) -> bool {
        self == AgentKind::Explore
    }

    /// The step limit of this agent from the settings.
    /// @param config - the `[agents]` settings
    pub fn steps(self, config: &AgentsConfig) -> u32 {
        match self {
            AgentKind::Explore => config.explore.steps,
            AgentKind::General => config.general.steps,
        }
    }
}

/// The context a child starts with.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ContextChoice {
    /// A copy of the parent's conversation, then the directive.
    Inherit,
    /// The parent's system message, then one brief.
    Fresh,
}

impl ContextChoice {
    /// The name written in records.
    pub fn name(self) -> &'static str {
        match self {
            ContextChoice::Inherit => "inherit",
            ContextChoice::Fresh => "fresh",
        }
    }
}

/// One `task` call, checked.
#[derive(Debug, Clone, PartialEq)]
pub struct ChildSpec {
    /// What to find or do, from the model.
    pub prompt: String,
    /// Which agent runs it.
    pub agent: AgentKind,
    /// The context it starts with.
    pub context: ContextChoice,
    /// The most requests it may make.
    pub steps: u32,
}

/// How a child ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChildStatus {
    /// It replied with its report.
    Done,
    /// It reached its step limit.
    StepLimit,
    /// Ctrl+C stopped it.
    Interrupted,
    /// A model call failed.
    ModelError,
    /// Its replies could not be used.
    FormatErrors,
    /// The wall time limit was reached.
    TimeLimit,
    /// Anything else, such as a hook that ended the session.
    Stopped,
}

impl ChildStatus {
    /// Maps the status of the child's turn to a child status.
    /// @param status - the `TurnEnd` status
    pub fn from_turn(status: &str) -> ChildStatus {
        match status {
            "Replied" | "Submitted" => ChildStatus::Done,
            "LimitsExceeded" => ChildStatus::StepLimit,
            "Interrupted" => ChildStatus::Interrupted,
            "ModelError" => ChildStatus::ModelError,
            "RepeatedFormatError" => ChildStatus::FormatErrors,
            "TimeExceeded" => ChildStatus::TimeLimit,
            _ => ChildStatus::Stopped,
        }
    }

    /// The words the first line of a result uses.
    pub fn label(self) -> &'static str {
        match self {
            ChildStatus::Done => "done",
            ChildStatus::StepLimit => "step limit",
            ChildStatus::Interrupted => "interrupted",
            ChildStatus::ModelError => "model error",
            ChildStatus::FormatErrors => "format errors",
            ChildStatus::TimeLimit => "time limit",
            ChildStatus::Stopped => "stopped",
        }
    }
}

/// One command the child ran, as the result reports it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChildCommand {
    /// The command text, or `edit <path>` for the edit tool.
    pub command: String,
    /// The return code.
    pub returncode: i64,
    /// The files this command changed, from its change list.
    pub changed: Vec<String>,
}

/// What a finished child hands back to the parent.
#[derive(Debug, Clone, PartialEq)]
pub struct ChildOutcome {
    /// How it ended.
    pub status: ChildStatus,
    /// Its final reply, or the error text.
    pub report: String,
    /// The commands it ran, in order.
    pub commands: Vec<ChildCommand>,
    /// Model requests it made.
    pub steps: u32,
    /// Prompt tokens it sent, cached ones included.
    pub input_tokens: u64,
    /// Tokens it received.
    pub output_tokens: u64,
    /// Prompt tokens the server read from its cache.
    pub cache_read_tokens: u64,
    /// Dollars.
    pub cost: f64,
    /// Seconds it ran.
    pub seconds: f64,
    /// Its journal file.
    pub journal: String,
}

/// The record of one child, in the parent's tool result `extra.sub_agent` and in
/// `info.sub_agents` of the trajectory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SubAgentRecord {
    /// 1 for the session's first child.
    pub number: u32,
    /// `explore` or `general`.
    pub agent: String,
    /// `inherit` or `fresh`.
    pub context: String,
    /// The status label.
    pub status: String,
    /// Model requests.
    pub steps: u32,
    /// Commands run.
    pub commands: usize,
    /// Prompt tokens sent.
    pub input_tokens: u64,
    /// Tokens received.
    pub output_tokens: u64,
    /// Prompt tokens read from the cache.
    pub cache_read_tokens: u64,
    /// Dollars.
    pub cost: f64,
    /// Seconds.
    pub seconds: f64,
    /// The child's journal.
    pub journal: String,
    /// The files it changed.
    pub changed: Vec<String>,
    /// Characters of the result the parent received.
    pub result_chars: usize,
}
