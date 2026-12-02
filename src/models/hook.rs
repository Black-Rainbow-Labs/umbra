//! Hooks: commands the person configures that Umbra runs at fixed points of the agent loop. These
//! are the plain data types: the events, one configured hook, the settings under `[hooks]`, a
//! hook's answer, and the record of one hook run.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A fixed point of the agent loop where hooks run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HookEvent {
    SessionStart,
    UserPromptSubmit,
    PreToolUse,
    PostToolUse,
    PreCompact,
    PostCompact,
    Stop,
    Notification,
    SessionEnd,
}

impl HookEvent {
    /// Every event, in the order the documentation lists them.
    pub const ALL: [HookEvent; 9] = [HookEvent::SessionStart, HookEvent::UserPromptSubmit, HookEvent::PreToolUse, HookEvent::PostToolUse, HookEvent::PreCompact, HookEvent::PostCompact, HookEvent::Stop, HookEvent::Notification, HookEvent::SessionEnd];

    /// The name used in the configuration, such as `pre_tool_use`.
    pub fn key(self) -> &'static str {
        match self {
            HookEvent::SessionStart => "session_start",
            HookEvent::UserPromptSubmit => "user_prompt_submit",
            HookEvent::PreToolUse => "pre_tool_use",
            HookEvent::PostToolUse => "post_tool_use",
            HookEvent::PreCompact => "pre_compact",
            HookEvent::PostCompact => "post_compact",
            HookEvent::Stop => "stop",
            HookEvent::Notification => "notification",
            HookEvent::SessionEnd => "session_end",
        }
    }

    /// The `hook_event_name` sent to the hook: Claude Code's spelling, so a script written for
    /// Claude Code finds the value it expects.
    pub fn wire_name(self) -> &'static str {
        match self {
            HookEvent::SessionStart => "SessionStart",
            HookEvent::UserPromptSubmit => "UserPromptSubmit",
            HookEvent::PreToolUse => "PreToolUse",
            HookEvent::PostToolUse => "PostToolUse",
            HookEvent::PreCompact => "PreCompact",
            HookEvent::PostCompact => "PostCompact",
            HookEvent::Stop => "Stop",
            HookEvent::Notification => "Notification",
            HookEvent::SessionEnd => "SessionEnd",
        }
    }

    /// Reads an event from its configuration name or its Claude Code name.
    /// @param name - `pre_tool_use` or `PreToolUse`
    pub fn parse(name: &str) -> Option<HookEvent> {
        HookEvent::ALL.into_iter().find(|event| event.key() == name || event.wire_name().eq_ignore_ascii_case(name))
    }
}

/// The settings under `[hooks]` that merge like any other setting. The hook lists themselves are
/// read by `load_hooks`, which joins the lists of every file instead of replacing them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct HooksConfig {
    /// False turns every hook off. `--no-hooks` does the same for one run.
    pub enabled: bool,
    /// How many times in a row stop hooks may hold one turn open.
    pub max_stop_blocks: u32,
    /// The most hook text one event adds to the model's context, in characters.
    pub output_limit_chars: usize,
    /// The `-c` files of this run, which can define hooks too. Set from the command line.
    #[serde(skip)]
    pub extra_files: Vec<std::path::PathBuf>,
    /// `--trust-project-hooks`: project hooks run in this run without recorded approval.
    #[serde(skip)]
    pub trust_this_run: bool,
}

impl Default for HooksConfig {
    /// On, three stop blocks in a row, and 4,000 characters of hook text per event.
    fn default() -> Self {
        HooksConfig { enabled: true, max_stop_blocks: 3, output_limit_chars: 4000, extra_files: Vec::new(), trust_this_run: false }
    }
}

/// How a hook is started.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum HookRun {
    /// A program and its arguments, started directly with no shell.
    Args(Vec<String>),
    /// A command line run in the bash tool's shell, with no profile or rc file.
    Shell(String),
}

/// What a hook failure does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OnError {
    /// Show a notice and continue.
    #[default]
    Warn,
    /// Treat the failure as a block, with a reason that names it.
    Block,
}

/// One configured hook, as read from a config file.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct HookSpec {
    pub event: HookEvent,
    pub name: String,
    /// A tool name (`bash`, `edit`, `mcp__server__tool`) or a glob over those names.
    pub tool: Option<String>,
    /// A regular expression on the bash command text.
    pub command: Option<String>,
    /// Globs on the files a tool call changed, or the file an `edit` is about to change.
    pub paths: Vec<String>,
    pub run: HookRun,
    /// Seconds the hook may take.
    pub timeout: u64,
    pub on_error: OnError,
    /// Started and not waited for; its output has no effect.
    pub background: bool,
    /// One process per session that gets one JSON line per event.
    pub persistent: bool,
    /// Stop hooks only: run only when the turn changed files.
    pub when_changed: bool,
    /// The config file the hook came from.
    pub source: PathBuf,
    /// True when it came from the project's own `.umbra/config.toml`, which needs approval.
    pub project: bool,
}

/// The default time a hook may take, in seconds.
pub const DEFAULT_HOOK_TIMEOUT: u64 = 60;

/// A decision a hook can return.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HookDecision {
    Allow,
    Deny,
    Ask,
    Block,
}

/// A hook's answer, read from its exit code and output.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct HookAnswer {
    pub decision: Option<HookDecision>,
    /// Text for the model on deny or block; shown to the person as well.
    pub reason: Option<String>,
    /// Text added for the model.
    pub context: Option<String>,
    pub updated_input: Option<Value>,
    pub updated_output: Option<String>,
    /// Variables for later commands of the session, from `session_start`.
    pub env: BTreeMap<String, String>,
    /// Text shown to the person, not to the model.
    pub message: Option<String>,
    /// True ends the session after this event.
    pub end_session: bool,
    /// Plain stdout that was not one JSON object.
    pub plain_text: Option<String>,
    /// Problems with the answer, each shown to the person.
    pub warnings: Vec<String>,
    /// Set when the hook failed: could not start, timed out, exited with an unexpected code.
    pub error: Option<String>,
}

/// The record of one hook run, kept with the message it relates to and in `hooks.jsonl`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct HookRunRecord {
    pub event: String,
    pub hook: String,
    pub source: String,
    pub duration_ms: u64,
    pub exit_code: Option<i32>,
    /// What Umbra did with the answer: `allow`, `deny`, `block`, `context`, `none` and so on.
    pub decision: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub stdout: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub stderr: String,
    /// When it started, in seconds since the Unix epoch.
    pub at: f64,
}
