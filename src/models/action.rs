//! What the model asked Umbra to do, and what came back.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::image::ImageData;

/// One thing to run. A model response can hold several in tool mode and exactly one in text mode.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Action {
    /// A shell command run in the environment.
    Bash {
        command: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tool_call_id: Option<String>,
        /// Seconds the model asked this command to be allowed, within the configured maximum.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        timeout: Option<u64>,
    },
    /// A call to a tool on an MCP server.
    Mcp { server: String, tool: String, arguments: Value, #[serde(default, skip_serializing_if = "Option::is_none")] tool_call_id: Option<String> },
}

impl Action {
    /// Returns the id of the tool call that produced this action, if it came from a tool call.
    pub fn tool_call_id(&self) -> Option<&str> {
        match self {
            Action::Bash { tool_call_id, .. } | Action::Mcp { tool_call_id, .. } => tool_call_id.as_deref(),
        }
    }

    /// Returns a one line description used for confirmation prompts and the whitelist.
    pub fn describe(&self) -> String {
        match self {
            Action::Bash { command, .. } => command.clone(),
            Action::Mcp { server, tool, arguments, .. } => format!("mcp {server}.{tool} {arguments}"),
        }
    }
}

/// The result of running one action. Mirrors mini-swe-agent's `{output, returncode, exception_info}`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Observation {
    pub output: String,
    pub returncode: i32,
    pub exception_info: String,
    /// Images the action returned. Only MCP tools return them.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub images: Vec<ImageData>,
    /// When the action started, in seconds since the Unix epoch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub started_at: Option<f64>,
    /// How long the action took, in milliseconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    /// The file holding the whole output, when it was too long to show the model whole.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_file: Option<String>,
    /// The outside path that made the workspace guard refuse the command, which then did not run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocked_path: Option<String>,
    /// The shell's directory after the command, as a path from the working directory with forward
    /// slashes, when it is below the working directory and `environment.show_cwd` is on (E34).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// The files the command changed, such as `M Makefile: 1 line added`, when
    /// `environment.change_summary` is on (E35). Empty when nothing changed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub changed: Vec<String>,
    /// With `environment.unseen_text_check`: the runs of non ASCII characters the command added to
    /// a changed file that the file did not hold before, as the index of the file's entry in
    /// `changed` and the run (E38). The agent adds the ones the session has never shown to that
    /// entry. Never shown to the model as they are.
    #[serde(skip)]
    pub new_text: Vec<(usize, String)>,
    /// The test names defined on lines the action added to a code file (E57), for the requirement
    /// check of `requirement_check_wording = "changed_listed"`. Never shown to the model as they are.
    #[serde(skip)]
    pub added_test_names: Vec<String>,
}

impl Observation {
    /// Builds an observation for an action that failed before or while running.
    /// @param output - any partial output that was captured
    /// @param error - the error description shown to the model
    pub fn failed(output: impl Into<String>, error: impl Into<String>) -> Self {
        Observation { output: output.into(), returncode: -1, exception_info: error.into(), ..Default::default() }
    }
}
