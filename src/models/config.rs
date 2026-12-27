//! Umbra's settings. Every field has a default, so an empty config file is a valid config.
//! The files are merged in order: built in defaults, `~/.umbra/config.toml`,
//! `<project>/.umbra/config.toml`, each `--config` file, then command line flags.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// How the model asks for actions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ActionFormat {
    /// Native tool calling with a `bash` tool and one tool per MCP tool. The mini-swe-agent v2 default.
    Tools,
    /// Plain text with exactly one fenced code block per reply. Works with any model.
    Text,
}

/// How a turn ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Finish {
    /// A reply with no command ends the turn and goes to the person, as in Claude Code.
    Reply,
    /// Every reply needs a command, and a command that prints COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT
    /// ends the run. The mini-swe-agent behavior, for benchmark runs.
    Submit,
}

/// Whether a person approves each action.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Ask before every action that is not on the whitelist.
    Confirm,
    /// Run every action without asking.
    Yolo,
    /// The person types the commands and the model is not called.
    Human,
    /// Refuse every action that is not on the whitelist, without asking. Needs no terminal, so a
    /// script can ask a question without letting the model run anything.
    Refuse,
}

/// What the model is told when refuse mode refuses its commands.
pub const REFUSED_IN_REFUSE_MODE: &str = "Commands not executed. Umbra is in refuse mode, so it runs no command and changes no file. Answer from what you already know, and say which command you would have run and why.";

/// The top level config.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UmbraConfig {
    /// `provider/model`, for example `anthropic/claude-haiku-5-5` or `local/qwen`.
    pub model: String,
    /// The effort level for the model in use: none, minimal, low, medium, high, xhigh or max.
    /// Empty or `default` sends nothing, so the provider's own settings apply. A level the model
    /// does not take is sent as the nearest level below it (`models::effort`).
    pub effort: String,
    /// Named models (`[models.opus]` tables) and the older list of `provider/model` strings, both
    /// offered in the model pickers after `model`.
    pub models: ModelsConfig,
    pub mode: Mode,
    pub action_format: ActionFormat,
    /// How a turn ends: `reply` (a reply with no command) or `submit` (the submit command).
    pub finish: Finish,
    pub step_limit: u32,
    pub cost_limit: f64,
    pub wall_time_limit_seconds: u64,
    pub max_consecutive_format_errors: u32,
    /// When the model replies to end its turn right after a command that changed files, with no
    /// command run since, send it one message asking it to run the check that proves the change
    /// and compare the result with the request. Once per turn. Off by default: in task-2617 (E3) it
    /// did not raise the hard tier pass rate by more than the noise band and cost 30% more tokens.
    pub finish_check: bool,
    /// How the model is asked to check each stated requirement before its final reply. `off`;
    /// `prompt`, one line in the system prompt; `message`, one short message, once per
    /// turn, when the model ends a turn in which it changed files and the request has a list of
    /// five or more items; `short`, one short message, once per turn, when the model ends a turn
    /// that changed files within `requirement_check_max_requests` model calls (task-2766, E42);
    /// `auto`, the default, is `off` for the Anthropic provider and `short` for every other one.
    pub requirement_check: String,
    /// With `requirement_check = "short"`: the most model calls a turn may have used for the
    /// message to be sent. 10 by default.
    pub requirement_check_max_requests: usize,
    /// With `requirement_check = "short"`: the wording of the message. `probe` asks
    /// for inputs the examples do not show; `nearest` asks for one command that runs them and says
    /// to treat an input the rules do not settle like the nearest one they name (task-2766, E46);
    /// `unrun` asks the same for inputs the model has not run yet (E51); `mirror` also asks for each invalid input the request names, repeated in every other part of the input (E52); `count` also asks for at least five invalid inputs the request does not name (E52);
    /// `count_new` sends the `count` text when the turn created a source file and `nearest` otherwise (E52b);
    /// `changed_only` sends `nearest` when the turn created a source file and otherwise the `nearest` text with a fix
    /// allowed only in a file the turn already changed (E54). `changed_only` is the default: config-default passed 24 of
    /// 24 with it after a check that led to an edit of a forbidden file failed a full run. `changed_names` is `changed_only`
    /// with one more sentence in a turn that created no source file, asking to compare every name the request spells out (E55).
    /// `changed_listed` is `changed_only` followed, when the turn added test definitions, by the list of those names (E57).
    pub requirement_check_wording: String,
    /// With `requirement_check = "short"`: how the replies after the message think. `on`;
    /// `first_off` (default), the reply right after it with thinking off (task-2766, E42b); `off`, every reply
    /// until the turn ends with thinking off (E42c).
    pub requirement_check_thinking: String,
    /// With `requirement_check = "short"`: send the message only when the turn changed a source
    /// code file, such as `.js`, `.py` or `.rs` (task-2766, E42d). True by default.
    pub requirement_check_code_only: bool,
    /// Offer the `edit` tool beside `bash` in tool mode: an exact text replacement that keeps the
    /// file's line endings and encoding. On by default (task-2766, E5b): with it, edit-precision
    /// failed 2 cells in 300 against 10 with `bash` alone.
    pub edit_tool: bool,
    /// The `edit` tool's description also says to add lines at the end of a file with bash
    /// (task-2766, E43). Off by default.
    pub edit_tool_append_hint: bool,
    /// Which of Umbra's own tools the model is offered.
    pub tools: ToolsConfig,
    /// A command result with return code 0 and no output is sent as one short line,
    /// `{"returncode": 0, "output": ""}`, with no line breaks or indentation (task-2766, E44b).
    /// On by default.
    pub compact_empty_result: bool,
    /// In tool mode, a reply with no tool call whose text holds tool call markup (`<tool_call>` and
    /// `<function=`) is sent back as a format error instead of ending the turn (task-2766, E49).
    /// On by default: such replies ended the turn in 2 of 5,681 eval cells, and both cells failed.
    pub text_tool_call_check: bool,
    /// When this many replies in a row in a turn each run the same short command (equal once digits
    /// are replaced, return code 0, at most 200 characters of output), the last result gets one line
    /// saying independent commands can go in one reply as several tool calls; once per turn
    /// (task-2766, E50). 3 by default: long-300-resume then ran under 100 requests in 11 of 12 cells,
    /// against 5 of 15 without it. 0 turns it off.
    pub repeat_notice_after: usize,
    /// Add a line to the system prompt in tool mode asking the model to send commands that do not
    /// depend on each other, such as reading three files, as several tool calls in one reply.
    pub batch_commands: bool,
    /// On Windows, add a line to the system prompt saying that Windows programs do not see Git
    /// Bash's `/tmp`, so a script written there runs through `cygpath -w`. Off by default.
    pub windows_temp_note: bool,
    /// Add a line to the system prompt asking the model to read a test failure in one command
    /// instead of running the tests again with another filter. Off by default.
    pub test_failure_note: bool,
    /// Give each session a scratch folder beside its session file, and ask the model in the system
    /// prompt to put helper scripts and backups there instead of in the project or `/tmp`. Off by
    /// default.
    pub scratch_folder: bool,
    /// Save a command output longer than 10,000 characters whole to a file next to the
    /// trajectory, show the model where it is, and cut lines over 2,000 characters in what the
    /// model sees. Off by default: in task-2643 (E6) the large-output pass rate stayed at 100% and
    /// prompt tokens per passed task rose 32%, because the model read parts of the file back.
    pub output_spill: bool,
    /// Ask for a follow up task when the agent submits, instead of exiting.
    pub confirm_exit: bool,
    /// An empty line at the task prompt or the follow up prompt asks again instead of ending the run.
    pub keep_open: bool,
    /// Draw the status bar under the output in a terminal: context use, room before compaction
    /// and the compaction count.
    pub status_bar: bool,
    /// Draw the UMBRA banner with the version, model and folder when a run starts in a terminal.
    pub banner: bool,
    /// Open on the terminal's alternate screen with a scrollable transcript, as Claude Code's
    /// fullscreen mode does. Only in an interactive terminal.
    pub fullscreen: bool,
    /// Turn on mouse reporting in the fullscreen view, so clicks and drags reach Umbra. Off, the
    /// terminal selects text itself and everything is done with the keyboard.
    pub mouse: bool,
    /// Color the code in fenced code blocks of replies by its language.
    pub syntax_highlight: bool,
    /// The check for a newer Umbra release.
    pub updates: UpdatesConfig,
    pub sessions: SessionsConfig,
    pub usage: UsageConfig,
    /// The anonymous usage statistics.
    pub telemetry: TelemetryConfig,
    /// Print every detail of the run: step headings with the cost, whole command outputs, full
    /// format errors and every compaction attempt. Off, routine events take one line each.
    pub verbose: bool,
    /// Regexes. A command that matches one at its start runs without confirmation.
    pub whitelist_actions: Vec<String>,
    /// Where the trajectory JSON is written. Empty means `~/.umbra/trajectories/<time>.traj.json`.
    pub output: String,
    pub environment: EnvironmentConfig,
    pub providers: BTreeMap<String, ProviderConfig>,
    pub sources: SourcesConfig,
    pub instructions: InstructionsConfig,
    pub skills: SkillsConfig,
    pub commands: CommandsConfig,
    pub mcp: McpConfig,
    /// MCP servers defined in Umbra's own config, in the same shape as Claude Code's `mcpServers`.
    pub mcp_servers: BTreeMap<String, Value>,
    pub templates: TemplatesConfig,
    pub compaction: CompactionConfig,
    pub images: ImagesConfig,
    /// Memory between sessions, on unless `[memory] enabled = false`.
    pub memory: crate::models::memory::MemoryConfig,
    /// Plan mode: the guard while planning.
    pub plan: crate::models::plan::PlanConfig,
    /// The settings under `[hooks]`. The hook lists are read by `load_hooks`.
    pub hooks: crate::models::hook::HooksConfig,
    /// Sub agents: the `task` tool, off unless `[agents] enabled = true`.
    pub agents: crate::models::sub_agent::AgentsConfig,
}

/// Resolves `requirement_check = "auto"` for a provider kind: `off` for Claude models through the
/// Anthropic provider, where the check's extra replies cost more than they found on Haiku 5.5
/// (task-3026: hard tier pass rate 90.0% without it against 85.8% with it, output tokens 31%
/// lower), and `short` for every other provider, where the local model's numbers were measured
/// with it. Any other value is returned as it is.
/// @param setting - the configured value
/// @param provider_kind - `anthropic`, `openai` or `replay`
pub fn resolve_requirement_check(setting: &str, provider_kind: &str) -> String {
    match (setting, provider_kind) {
        ("auto", "anthropic") => "off".into(),
        ("auto", _) => "short".into(),
        (other, _) => other.into(),
    }
}

/// Fills the compaction settings that are chosen by provider kind when the config leaves them
/// unset. On Claude Haiku 5.5, a kept first part of 0.28 of the window with 0.1 protected raised
/// the cache hit rate of the 5 requests after a compaction from 80.4% to 90.7% and the compaction
/// pass rate from 94.4% to 98.1% (task-3026). The local model keeps the values its numbers were
/// measured with.
/// @param compaction - the compaction settings
/// @param provider_kind - `anthropic`, `openai` or `replay`
pub fn resolve_compaction(compaction: &mut CompactionConfig, provider_kind: &str) {
    let anthropic = provider_kind == "anthropic";
    compaction.keep_first_ratio.get_or_insert(if anthropic { 0.28 } else { 0.0 });
    compaction.protect_recent_ratio.get_or_insert(if anthropic { 0.1 } else { 0.2 });
}

/// The output limit when the config leaves it unset: 20,000 characters for the Anthropic provider,
/// where a file of 10,000 to 20,000 characters then takes one read instead of two (task-3026: the
/// inventory-64k-reconcile cells that reached the step limit read each 12,500 character file in two
/// calls), and 10,000 for every other provider, as the local model was measured.
/// @param environment - the environment settings
/// @param provider_kind - `anthropic`, `openai` or `replay`
pub fn resolve_output_limit(environment: &mut EnvironmentConfig, provider_kind: &str) {
    environment.output_limit_chars.get_or_insert(if provider_kind == "anthropic" { 20_000 } else { 10_000 });
}

impl Default for UmbraConfig {
    /// The settings used when no config file says otherwise.
    fn default() -> Self {
        UmbraConfig {
            model: String::new(),
            effort: String::new(),
            models: ModelsConfig::default(),
            mode: Mode::Confirm,
            action_format: ActionFormat::Tools,
            finish: Finish::Reply,
            step_limit: 0,
            cost_limit: 0.0,
            wall_time_limit_seconds: 0,
            max_consecutive_format_errors: 3,
            finish_check: false,
            requirement_check: "auto".into(),
            requirement_check_max_requests: 10,
            requirement_check_wording: "changed_only".into(),
            requirement_check_thinking: "first_off".into(),
            requirement_check_code_only: true,
            edit_tool: true,
            edit_tool_append_hint: false,
            tools: ToolsConfig::default(),
            compact_empty_result: true,
            text_tool_call_check: true,
            repeat_notice_after: 3,
            batch_commands: false,
            windows_temp_note: false,
            test_failure_note: false,
            scratch_folder: false,
            output_spill: false,
            confirm_exit: true,
            keep_open: false,
            status_bar: true,
            banner: true,
            fullscreen: true,
            mouse: true,
            syntax_highlight: true,
            updates: UpdatesConfig::default(),
            sessions: SessionsConfig::default(),
            usage: UsageConfig::default(),
            telemetry: TelemetryConfig::default(),
            verbose: false,
            whitelist_actions: Vec::new(),
            output: String::new(),
            environment: EnvironmentConfig::default(),
            providers: BTreeMap::new(),
            sources: SourcesConfig::default(),
            instructions: InstructionsConfig::default(),
            skills: SkillsConfig::default(),
            commands: CommandsConfig::default(),
            mcp: McpConfig::default(),
            mcp_servers: BTreeMap::new(),
            templates: TemplatesConfig::default(),
            compaction: CompactionConfig::default(),
            images: ImagesConfig::default(),
            memory: crate::models::memory::MemoryConfig::default(),
            plan: crate::models::plan::PlanConfig::default(),
            hooks: crate::models::hook::HooksConfig::default(),
            agents: crate::models::sub_agent::AgentsConfig::default(),
        }
    }
}

/// Where commands run.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct EnvironmentConfig {
    /// `local` or `docker`.
    pub kind: String,
    /// Working directory. Empty means the directory Umbra was started in (local) or `/` (docker).
    pub cwd: String,
    /// Seconds before a command is killed, unless the model asks for another timeout.
    pub timeout: u64,
    /// The most seconds the model may ask a command to be allowed with the bash tool's
    /// `timeout` argument.
    pub max_timeout: u64,
    /// The program and flags that run a command string. Empty means bash, found automatically.
    pub shell: Vec<String>,
    /// Extra environment variables for every command.
    pub env: BTreeMap<String, String>,
    /// Local bash only: each command starts in the working directory and with the exported
    /// variables the previous command ended with, as in one shell kept for the session. On by
    /// default since task-2643 (E10): on the hard tier it cut requests per passed task from 26 to
    /// 22 and completion tokens per passed task 21%, with no session scenario failing.
    pub persistent_shell: bool,
    /// Local only: what happens to a command that names a path outside the working directory.
    /// `block` does not run it and tells the model why, `ask` asks the person in confirm mode and
    /// refuses otherwise, `off` (the default since task-3432) runs it (task-2712, E28).
    pub workspace_guard: String,
    /// Folders the workspace guard allows besides the working directory, the temp folder,
    /// Umbra's own folder, the program folders and the folders on PATH.
    pub allowed_paths: Vec<String>,
    /// The most characters of a command's output the model is shown, half from the start and half
    /// from the end (task-2712, E30). At 20,000 or more the system prompt asks for whole file reads.
    /// Unset, it is chosen by provider kind: 20,000 for the Anthropic provider, 10,000 for the others.
    pub output_limit_chars: Option<usize>,
    /// Local only: a command result names the shell's directory, as a path from the working
    /// directory, whenever the shell is in a folder below it (task-2766, E34). At the working
    /// directory itself the field is left out. On by default.
    pub show_cwd: bool,
    /// Local only: a command result lists the files the command changed in the working directory,
    /// with the lines changed and any change of line endings, byte order mark or final newline
    /// (task-2766, E35 and E35b). On by default. Off for a session whose working directory has more
    /// than 5,000 files.
    pub change_summary: bool,
    /// Local only, with `change_summary`: when a command adds a run of non ASCII characters to a
    /// changed file, and that run appears nowhere in the file before, the task, or any output so
    /// far, the file's entry says so and names the code points, with the closest text in the
    /// person's messages (task-2766, E38 and E38b). On by default: with it, unicode-locale-entry
    /// passed 96 of 96 against 11 failures in 240 cells before.
    pub unseen_text_check: bool,
    /// Local only, with `change_summary`: the list leaves out a file the command only appended
    /// whole lines to with `>>` and names, in the file's own line ending (task-2766, E44). On by
    /// default: long-300-resume fell from 5.30M to 4.02M prompt tokens a cell with no pass lost.
    pub change_summary_skip_appends: bool,
    /// Local posix shells only: each command is written to a script file in the temp folder and the
    /// shell runs the file, instead of taking the text after `-c` (task-2766, E53). Git bash on
    /// Windows cuts a `-c` argument at about 8,170 characters and turns two backslashes in a row
    /// into one, so a file written with a long heredoc arrived cut off. On by default: on the long
    /// hard tasks no heredoc was cut, and reasoning fell from 12,745 to 11,421 a cell.
    pub command_file: bool,
    /// Local only: a line of command output that is not valid UTF-8 is decoded with the Windows ANSI code
    /// page (1252 on an English system) instead of as UTF-8 with U+FFFD for each bad byte (task-2766, E56).
    /// Python on Windows writes to a pipe in that code page, so every accented letter it printed reached the
    /// model as U+FFFD. Lines that are valid UTF-8 are not changed. Other systems keep the UTF-8 decode.
    pub output_code_page: bool,
    pub image: String,
    pub docker_executable: String,
    pub run_args: Vec<String>,
    /// Host environment variables copied into the container when they are set.
    pub forward_env: Vec<String>,
}

impl Default for EnvironmentConfig {
    /// A 120 second timeout that the model may raise to 600 for one command, and pagers turned off.
    fn default() -> Self {
        let env = [("PAGER", "cat"), ("MANPAGER", "cat"), ("LESS", "-R"), ("PIP_PROGRESS_BAR", "off"), ("TQDM_DISABLE", "1"), ("GIT_PAGER", "cat")]
            .into_iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        EnvironmentConfig {
            kind: "local".into(),
            cwd: String::new(),
            timeout: 120,
            max_timeout: 600,
            shell: Vec::new(),
            persistent_shell: true,
            workspace_guard: "off".into(),
            allowed_paths: Vec::new(),
            output_limit_chars: None,
            show_cwd: true,
            change_summary: true,
            unseen_text_check: true,
            change_summary_skip_appends: true,
            command_file: true,
            output_code_page: false,
            env,
            image: String::new(),
            docker_executable: "docker".into(),
            run_args: vec!["--rm".into()],
            forward_env: Vec::new(),
        }
    }
}

/// One model provider. `kind` picks the wire format.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ProviderConfig {
    /// `anthropic`, `openai` (any OpenAI compatible server, including llama.cpp) or `replay`.
    pub kind: String,
    pub base_url: String,
    /// Read the API key from this environment variable.
    pub api_key_env: String,
    /// The API key itself. Prefer `api_key_env` so the key is not stored in a file.
    pub api_key: String,
    /// Anthropic only: `auto` (API key, then Claude Code's login), `api_key`, or `claude_code`.
    pub auth: String,
    pub headers: BTreeMap<String, String>,
    pub max_tokens: Option<u32>,
    /// Only sent when set. Current Claude models reject any value other than the default.
    pub temperature: Option<f64>,
    /// Anthropic only: `output_config.effort` (`low`, `medium`, `high`, `xhigh`, `max`).
    pub effort: Option<String>,
    /// Dollars per million input tokens. Used when the model is not in the built in price table.
    pub input_cost_per_mtok: Option<f64>,
    pub output_cost_per_mtok: Option<f64>,
    /// Extra JSON fields merged into every request body.
    pub extra_body: BTreeMap<String, Value>,
    /// Replay only: a JSON file holding a list of scripted replies.
    pub replay_file: String,
    pub max_retries: Option<u32>,
    /// OpenAI compatible servers only: stream the reply, so Ctrl+C closes the connection and the
    /// server stops generating. On unless set to false.
    pub stream: Option<bool>,
    /// OpenAI compatible servers only: send each assistant message's reasoning text back to the
    /// server, exactly as it was streamed. A server that renders thinking into the prompt can then
    /// reuse its prompt cache for the whole history. On unless set to false.
    pub send_reasoning: Option<bool>,
    /// OpenAI compatible servers only, with `send_reasoning`: only the last N assistant replies of
    /// the history are sent with their reasoning text; older replies are sent without it
    /// (task-2766, E45). The session keeps every reply's reasoning. Unset sends it for every reply.
    pub reasoning_history: Option<usize>,
    /// OpenAI compatible servers only, with `send_reasoning`: replies before a floor are sent
    /// without their reasoning text. The floor moves to the last `reasoning_floor_keep` replies
    /// only when the reasoning between it and them reaches this many tokens and
    /// `reasoning_floor_share` of the last prompt, so the requests between two moves extend each
    /// other and the server's prompt cache holds (task-2766, E47). The floor is worked out again
    /// from the history on every request, so a resumed session sends the same requests. Unset
    /// means 2,000 unless `reasoning_history` is set; 0 sends every reply's reasoning.
    pub reasoning_floor_tokens: Option<u64>,
    /// With `reasoning_floor_tokens`: the share of the last prompt the reasoning must reach (default 0.15).
    pub reasoning_floor_share: Option<f64>,
    /// With `reasoning_floor_tokens`: the last replies that always keep their reasoning (default 2).
    pub reasoning_floor_keep: Option<usize>,
    /// With `reasoning_floor_tokens`: in replies before the floor, a tool call argument text longer
    /// than this many characters keeps its first line and a note in place of the rest (task-2766,
    /// E47b). It changes only requests after a floor move, which already miss the cache. Unset sends
    /// every argument whole.
    pub reasoning_floor_elide_chars: Option<usize>,
    /// OpenAI compatible servers only: send `chat_template_kwargs.preserve_thinking: true`, so a
    /// Qwen style chat template keeps the reasoning of earlier turns. Defaults to on for a server
    /// on this machine and off for any other server.
    pub preserve_thinking: Option<bool>,
    /// The model's context window in tokens, used instead of asking the server.
    pub context_window: Option<u64>,
    /// OpenAI compatible servers with a Qwen style chat template: `on` or `off` sends
    /// `chat_template_kwargs.enable_thinking`, and `first` thinks only on the first request of a
    /// turn (the one that answers a person's message). Unset leaves it to the server.
    pub thinking: Option<String>,
    /// OpenAI compatible servers: the `max_tokens` of an ordinary reply, smaller than `max_tokens`
    /// (task-2712, E29). A reply cut at this limit is kept with its reasoning and asked again once
    /// with the normal limit. Compaction summaries use the normal limit. Unset or 0 means no reply
    /// limit, and `thinking = "off"` turns it off.
    pub reply_limit: Option<u32>,
    /// How the reply after a cut is asked for: `thinking_off` (the default) sends
    /// `chat_template_kwargs.enable_thinking: false`, `thinking_on` leaves thinking on.
    pub reply_limit_resend: Option<String>,
    /// OpenAI compatible servers: the most reasoning tokens one agent reply may spend (task-2766,
    /// E33). The server ends the thinking at this many tokens inside the same reply, and the model
    /// answers from what it has thought. Sent as `reasoning_budget_field`. Not sent on compaction
    /// summaries, session titles, or a request with thinking off. Unset or 0 sends nothing.
    pub reasoning_budget: Option<u32>,
    /// The budget used in place of `reasoning_budget` once the current turn has changed a file: a
    /// successful `edit`, or a command whose result lists changed files (task-2766, Fable advice
    /// task-2788). Unset or 0 keeps `reasoning_budget` for the whole turn.
    pub reasoning_budget_after_change: Option<u32>,
    /// The request field that carries `reasoning_budget`: `thinking_budget` (NInfer, the default)
    /// or `thinking_token_budget` (vLLM).
    pub reasoning_budget_field: Option<String>,
    /// Whether the server keeps a conversation's prompt cache while another conversation runs:
    /// `one` or `many`. Unset means `many` for the `anthropic` kind and for a server of the
    /// `openai` kind that is not on this machine, and `one` otherwise. It decides the context a
    /// read only sub agent starts with.
    pub cache_keeps: Option<String>,
}

/// Which other harnesses' files Umbra reads. All are on by default.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SourcesConfig {
    pub umbra: bool,
    pub claude: bool,
    pub codex: bool,
    pub gemini: bool,
    pub opencode: bool,
    pub cursor: bool,
    pub copilot: bool,
    pub windsurf: bool,
    pub cline: bool,
    /// The shared `AGENTS.md` and `.agents/skills` conventions.
    pub agents: bool,
    pub vscode: bool,
    pub claude_desktop: bool,
}

impl Default for SourcesConfig {
    /// Turns every source on.
    fn default() -> Self {
        SourcesConfig { umbra: true, claude: true, codex: true, gemini: true, opencode: true, cursor: true, copilot: true, windsurf: true, cline: true, agents: true, vscode: true, claude_desktop: true }
    }
}

/// Instruction files such as CLAUDE.md and AGENTS.md.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct InstructionsConfig {
    pub enabled: bool,
    /// Stop adding files once this many bytes have been added.
    pub max_bytes: usize,
    /// More files to always include.
    pub extra_files: Vec<String>,
}

impl Default for InstructionsConfig {
    /// Instructions on, with a 256 KB budget.
    fn default() -> Self {
        InstructionsConfig { enabled: true, max_bytes: 256 * 1024, extra_files: Vec::new() }
    }
}

/// Agent Skills (folders holding a SKILL.md).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SkillsConfig {
    pub enabled: bool,
    /// More folders to search. Each holds skill folders.
    pub extra_paths: Vec<String>,
    /// Skill names to leave out.
    pub disabled: Vec<String>,
}

impl Default for SkillsConfig {
    /// Skills on.
    fn default() -> Self {
        SkillsConfig { enabled: true, extra_paths: Vec::new(), disabled: Vec::new() }
    }
}

/// Custom slash commands such as `.claude/commands/*.md`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct CommandsConfig {
    pub enabled: bool,
}

impl Default for CommandsConfig {
    /// Commands on.
    fn default() -> Self {
        CommandsConfig { enabled: true }
    }
}

/// The names of Umbra's own tools, which `tools.disabled` accepts.
pub const BUILTIN_TOOLS: &[&str] = &["bash", "edit", "tool_search", "recall", "remember", "task"];

/// Which of Umbra's own tools the model is offered. MCP tools are chosen with `mcp.disabled`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct ToolsConfig {
    /// Never offer these built in tools, whatever the other settings say. A call to one is refused.
    pub disabled: Vec<String>,
}

impl ToolsConfig {
    /// Returns true unless a built in tool is turned off here.
    /// @param name - the tool's name
    pub fn offers(&self, name: &str) -> bool {
        !self.disabled.iter().any(|disabled| disabled == name)
    }

    /// Refuses a name that is not a built in tool, and a run without `bash` in the two styles that
    /// need it: text mode runs bash blocks, and the submit style ends a turn with a command.
    /// @param action_format - how the model asks for actions
    /// @param finish - how a turn ends
    pub fn check(&self, action_format: ActionFormat, finish: Finish) -> Result<(), String> {
        if let Some(name) = self.disabled.iter().find(|name| !BUILTIN_TOOLS.contains(&name.as_str())) {
            return Err(format!("tools.disabled names '{name}', which is not a built in tool. Use {}. MCP servers are turned off with mcp.disabled", BUILTIN_TOOLS.join(", ")));
        }
        if !self.offers("bash") && (action_format != ActionFormat::Tools || finish != Finish::Reply) {
            return Err("tools.disabled names bash, which needs action_format = \"tools\" and finish = \"reply\"".into());
        }
        Ok(())
    }
}

/// MCP client settings.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct McpConfig {
    pub enabled: bool,
    /// Only start these servers. Empty means every server found.
    pub only: Vec<String>,
    /// Never start these servers.
    pub disabled: Vec<String>,
    pub startup_timeout_seconds: u64,
    pub call_timeout_seconds: u64,
    /// Send MCP tools by name only, with a `tool_search` tool that loads their definitions:
    /// `auto` when the definitions would take more than `defer_ratio` of the context window,
    /// `always`, or `never`.
    pub defer_tools: DeferTools,
    /// The share of the context window the MCP tool definitions may take before `auto` defers them.
    pub defer_ratio: f64,
}

/// When MCP tool definitions are deferred behind `tool_search`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeferTools {
    Auto,
    Always,
    Never,
}

impl Default for McpConfig {
    /// MCP on, every server, 30 second startup and 120 second calls, tools deferred when their
    /// definitions would take more than a tenth of the context window (Claude Code's default).
    fn default() -> Self {
        McpConfig { enabled: true, only: Vec::new(), disabled: Vec::new(), startup_timeout_seconds: 30, call_timeout_seconds: 120, defer_tools: DeferTools::Auto, defer_ratio: 0.1 }
    }
}

/// Jinja templates. An empty string means the built in template for the action format.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct TemplatesConfig {
    pub system: String,
    pub instance: String,
    pub observation: String,
    pub format_error: String,
    /// Text mode only: the regex that finds the command. It must have one capture group.
    pub action_regex: String,
    /// The request that asks the model to summarize the session when it is compacted.
    pub compact_summary: String,
    /// The message that carries the summary into the compacted history.
    pub compact_resume: String,
}

/// Context compaction. Sizes given as a ratio are shares of the model's context window, so
/// the same settings work for a 32,000 token local model and a 1,000,000 token Claude model.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct CompactionConfig {
    pub enabled: bool,
    /// The model's context window in tokens. 0 means ask the provider, then a built in table.
    pub context_window: u64,
    /// Compact when the estimated request size passes this share of the window.
    pub trigger_ratio: f64,
    /// A mask pass that leaves the estimate above this share is followed by a summary.
    pub target_ratio: f64,
    /// The newest command outputs worth this share of the window are never masked. Unset, it is
    /// chosen by provider kind: 0.1 for the Anthropic provider, 0.2 for the others.
    pub protect_recent_ratio: Option<f64>,
    /// The protected newest outputs are never more than this many tokens.
    pub protect_recent_max: u64,
    /// A mask pass must free at least this share of the window, or it masks nothing.
    pub min_reclaim_ratio: f64,
    /// The minimum a mask pass must free is never more than this many tokens.
    pub min_reclaim_max: u64,
    /// The newest turns worth this share of the window are kept word for word by a summary.
    pub keep_recent_ratio: f64,
    /// A mask pass, and the summary after it, never change the first part of the history worth
    /// this share of the window, so the request after them reads that part from the provider's
    /// prompt cache. 0 is off. Unset, it is chosen by provider kind: 0.28 for the Anthropic
    /// provider, 0 for the others.
    pub keep_first_ratio: Option<f64>,
    /// The kept first part is never more than this many tokens.
    pub keep_first_max: u64,
    /// Command outputs shorter than this many characters are never masked.
    pub mask_min_chars: usize,
    /// Work to a window of at most this many tokens, even when the model's is larger. A long
    /// session is then compacted before each request grows slow to process. 0 means no cap.
    pub max_context_tokens: u64,
}

impl Default for CompactionConfig {
    /// On, compacting at 80% of the window, with opencode's 40,000 and 20,000 token prune sizes
    /// as upper limits.
    fn default() -> Self {
        CompactionConfig {
            enabled: true,
            context_window: 0,
            trigger_ratio: 0.8,
            target_ratio: 0.6,
            protect_recent_ratio: None,
            protect_recent_max: 40_000,
            min_reclaim_ratio: 0.1,
            min_reclaim_max: 20_000,
            keep_recent_ratio: 0.1,
            keep_first_ratio: None,
            keep_first_max: 60_000,
            mask_min_chars: 400,
            max_context_tokens: 0,
        }
    }
}

/// Images the person attaches, and images MCP tools return.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ImagesConfig {
    /// Images whose long edge is bigger are scaled down to it. 0 never scales.
    pub max_long_edge: u32,
    /// Images whose base64 text is bigger than this many bytes are refused.
    pub max_bytes: usize,
    /// Attach image files named in a task, a follow up task or a comment.
    pub detect_paths: bool,
    /// How long an image stays: `session` keeps it in the history and in the saved session, `turn`
    /// never writes it to disk and replaces it with a short text when its turn ends.
    pub keep: String,
}

impl Default for ImagesConfig {
    /// Claude's 1568 pixel long edge and the Claude API's 10 MB limit, with path detection on, and
    /// images kept for the whole session.
    fn default() -> Self {
        ImagesConfig { max_long_edge: 1568, max_bytes: 10 * 1024 * 1024, detect_paths: true, keep: "session".into() }
    }
}

impl ImagesConfig {
    /// True when an image is kept only until its turn ends, and never saved. Any value other than
    /// `session` counts as this, so a mistake in the setting cannot save an image.
    pub fn only_for_turn(&self) -> bool {
        self.keep != "session"
    }
}

/// The values of `images.keep`.
pub const IMAGE_KEEP_CHOICES: &[&str] = &["session", "turn"];

/// How sessions are saved and listed.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct SessionsConfig {
    /// Ask the model for a session title and summary after the first turn.
    pub auto_title: bool,
    /// Write each session to disk, so it can be listed and resumed. Off, nothing of the
    /// conversation is written unless `output` names a trajectory file.
    pub save: bool,
}

impl Default for SessionsConfig {
    /// Titles on, and sessions saved.
    fn default() -> Self {
        SessionsConfig { auto_title: true, save: true }
    }
}

/// The weekly usage bar.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UsageConfig {
    /// Show the weekly usage bar for a Claude login.
    pub enabled: bool,
}

impl Default for UsageConfig {
    /// Usage on.
    fn default() -> Self {
        UsageConfig { enabled: true }
    }
}

/// The `[telemetry]` table: the anonymous usage statistics.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct TelemetryConfig {
    /// Send anonymous usage statistics: which commands and tools are used and how often they fail.
    pub enabled: bool,
}

impl Default for TelemetryConfig {
    /// Telemetry on.
    fn default() -> Self {
        TelemetryConfig { enabled: true }
    }
}

/// The `[updates]` table: how often Umbra looks for a newer release.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct UpdatesConfig {
    /// Look for a newer release when an interactive session starts.
    pub check: bool,
    /// Hours between two checks.
    pub interval_hours: u64,
}

impl Default for UpdatesConfig {
    /// One check a day.
    fn default() -> Self {
        UpdatesConfig { check: true, interval_hours: 24 }
    }
}

/// One `[models.<name>]` table: a short name for a provider and model.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct NamedModel {
    pub provider: String,
    pub model: String,
    /// Shown in pickers when set.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub label: String,
}

impl NamedModel {
    /// The `provider/model` string this name stands for.
    pub fn spec(&self) -> String {
        format!("{}/{}", self.provider, self.model)
    }

    /// Why this named model cannot be used, or None when it has a provider and a model.
    pub fn problem(&self) -> Option<&'static str> {
        match (self.provider.trim().is_empty(), self.model.trim().is_empty()) {
            (true, true) => Some("provider and model are not set"),
            (true, false) => Some("provider is not set"),
            (false, true) => Some("model is not set"),
            (false, false) => None,
        }
    }
}

/// The `models` setting. It is written either as a table of named models or, as before, as a list
/// of `provider/model` strings. A table entry may also be a plain `provider/model` string.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ModelsConfig {
    pub named: BTreeMap<String, NamedModel>,
    pub listed: Vec<String>,
}

impl ModelsConfig {
    /// Every `provider/model` string, named models first, without repeats. A named model with no
    /// provider or no model is left out.
    pub fn specs(&self) -> Vec<String> {
        let mut specs: Vec<String> = self.named.values().filter(|named| named.problem().is_none()).map(NamedModel::spec).collect();
        for spec in &self.listed {
            if !specs.contains(spec) {
                specs.push(spec.clone());
            }
        }
        specs
    }
}

impl Serialize for ModelsConfig {
    /// Writes the named models as a table, or the list when there are no named models.
    /// @param serializer - the output
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        if self.named.is_empty() { self.listed.serialize(serializer) } else { self.named.serialize(serializer) }
    }
}

impl<'de> Deserialize<'de> for ModelsConfig {
    /// Reads a list of `provider/model` strings or a table of named models.
    /// @param deserializer - the input
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        let mut models = ModelsConfig::default();
        match value {
            Value::Array(items) => models.listed = items.into_iter().filter_map(|v| v.as_str().map(String::from)).collect(),
            Value::Object(map) => {
                for (name, entry) in map {
                    let named = match entry {
                        Value::String(spec) => match spec.split_once('/') { Some((p, m)) => NamedModel { provider: p.into(), model: m.into(), label: String::new() }, None => continue },
                        other => serde_json::from_value(other).map_err(serde::de::Error::custom)?,
                    };
                    models.named.insert(name, named);
                }
            }
            Value::Null => {}
            _ => return Err(serde::de::Error::custom("models must be a list of provider/model strings or a table of named models")),
        }
        Ok(models)
    }
}
