//! Plan mode: the `[plan]` settings and the plan state a session keeps.
//!
//! A session in plan mode first investigates without changing files, ends that turn with a reply
//! that is its plan, and waits for approval before it does the work. The state is saved in the
//! session file, so resume and fork keep it. Every setting is off or neutral by default, so a
//! session that never enters plan mode sends the same requests as before.

use serde::{Deserialize, Serialize};

/// The `[plan]` table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanConfig {
    /// How planning keeps files unchanged: `enforce` refuses edits and commands that write, and
    /// reports files changed anyway; `prompt` only asks the model in the planning message.
    pub guard: String,
    /// How the plan is followed during the work: `off`, `tool` (the model keeps a step list with
    /// the `plan` tool, sent to it again on schedule) or `checklist` (the saved plan is sent again
    /// on schedule and the model says which steps are done).
    pub tracking: String,
    /// With tracking on, the plan is sent again every this many requests.
    pub remind_every: u32,
    /// What approval does with the context: `keep` continues the conversation, `clear` starts a
    /// new one that holds only the system prompt, the request and the plan.
    pub approve: String,
    /// Set for one run by `--plan` or `--plan-only`. Never read from or written to a file.
    #[serde(skip)]
    pub start: PlanStart,
}

/// How a run was asked to plan, from the command line.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum PlanStart {
    /// No plan flag.
    #[default]
    None,
    /// `--plan`: plan first. Without a terminal the plan approves itself and the work goes on.
    Plan,
    /// `--plan-only`: plan, save the plan and end the run.
    PlanOnly,
}

impl Default for PlanConfig {
    /// The guard on, tracking off, a reminder every 8 requests when tracking is turned on, and an
    /// approval that keeps the conversation.
    fn default() -> Self {
        PlanConfig { guard: "enforce".into(), tracking: "off".into(), remind_every: 8, approve: "keep".into(), start: PlanStart::None }
    }
}

/// The plan guard choices.
pub const PLAN_GUARDS: &[&str] = &["enforce", "prompt"];
/// The plan tracking choices.
pub const PLAN_TRACKING: &[&str] = &["off", "tool", "checklist"];
/// The approval choices.
pub const PLAN_APPROVALS: &[&str] = &["keep", "clear"];

/// Where a session is in plan mode.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PlanPhase {
    /// Not in plan mode.
    #[default]
    Off,
    /// Investigating: no file may change, and the next reply with no command is the plan.
    Planning,
    /// The plan is saved and waits for approval, a correction or a cancel.
    Ready,
    /// The plan was approved and the work is under way.
    Executing,
}

/// One step of the step list the `plan` tool keeps.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanStep {
    /// What the step does.
    pub step: String,
    /// `pending`, `doing` or `done`.
    pub status: String,
}

/// The plan state saved in the session file. Written only when the session used plan mode.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct PlanInfo {
    pub phase: PlanPhase,
    /// The request the plan is for, as the person typed it.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub request: String,
    /// The plan: the reply that ended planning.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub text: String,
    /// The plan file beside the session file, once a plan was saved.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub file: String,
    /// The step list kept with the `plan` tool.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<PlanStep>,
    /// Files changed while planning, found by the changed files check.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub changed_while_planning: Vec<String>,
}

impl PlanInfo {
    /// True when the session never used plan mode and has no step list, so nothing is saved.
    pub fn is_unused(&self) -> bool {
        self.phase == PlanPhase::Off && self.text.is_empty() && self.steps.is_empty()
    }
}
