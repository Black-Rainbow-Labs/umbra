//! The table behind the configuration modal: every setting that can be edited, which section it
//! is in, how it is edited and when a change takes effect. A test walks the default config and
//! fails when a key is in neither this table nor `EXCLUDED`.

/// A group of settings in the modal's left pane.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Section { Models, Providers, Compaction, Mcp, Behavior, Display, Environment, Discovery, Images, Templates }

impl Section {
    /// Every section, in the order the modal lists them.
    pub const ALL: [Section; 10] = [Section::Models, Section::Providers, Section::Compaction, Section::Mcp, Section::Behavior, Section::Display, Section::Environment, Section::Discovery, Section::Images, Section::Templates];

    /// The name shown in the left pane.
    pub fn label(self) -> &'static str {
        match self {
            Section::Models => "Models",
            Section::Providers => "Providers",
            Section::Compaction => "Compaction",
            Section::Mcp => "MCP",
            Section::Behavior => "Behavior",
            Section::Display => "Display",
            Section::Environment => "Environment",
            Section::Discovery => "Discovery",
            Section::Images => "Images",
            Section::Templates => "Templates",
        }
    }
}

/// How a setting is edited.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum FieldKind { Toggle, Integer { min: i64, max: i64 }, Float { min: f64, max: f64 }, Percent, Text, Secret, Choice(&'static [&'static str]), List, Map, Model, Url }

/// When a changed setting takes effect.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Applies { Now, NextModelCall, NextSession }

/// One editable setting.
#[derive(Debug, Clone, Copy)]
pub struct SettingSpec {
    /// The config path, such as `compaction.trigger_ratio`. A `*` stands for any table name.
    pub path: &'static str,
    pub section: Section,
    pub label: &'static str,
    pub help: &'static str,
    pub kind: FieldKind,
    pub applies: Applies,
}

/// Keys that are deliberately not in the modal, with the reason. A path covers itself and every
/// key under it. The coverage test reads it.
#[cfg_attr(not(test), allow(dead_code))]
pub const EXCLUDED: &[(&str, &str)] = &[
    ("output", "set per run with --output; the default folder is right for nearly everyone"),
    ("mcp_servers", "server definitions are JSON objects; the MCP section lists them but they are edited in the file"),
    ("providers", "edited one provider at a time through the providers.* settings"),
    ("memory.key_env", "read once when Umbra starts, from ~/.umbra/config.toml or --config; edited in the file"),
    ("memory.require_key", "a security setting a project cannot turn off; edited in the file"),
    ("memory.embedding_dir", "read once when Umbra starts, from ~/.umbra/config.toml or --config; edited in the file"),
    ("memory.rerank_depth", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.fusion", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.vector_weight", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.k", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.max_items", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.threshold_on", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.unit", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.window_tokens", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.index_summaries", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.hint", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.dates", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.stale_warning", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.order", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.placement", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.recency_half_life_days", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.query", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.index_on_start", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.recall_timeout_ms", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.block_note", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.records", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.index_before_compaction", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.inject_roles", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.max_per_session", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.query_stopwords", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.global_hints", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.block_style", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.tool_weight", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.dedupe", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.injection_filter", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pin_candidates", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.note_slots", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.budget_covers_pinned", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_order", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.global_pin_chars", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.note_slot_tokens", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.search_min_tokens", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.note_slot_boost", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.note_query_stopwords", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_rank", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_keywords", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_ties", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_min_terms", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_terms_clean", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_session_words", "a memory eval setting the hill climb chose; edited in the file"),
    ("memory.pinned_precedence", "a memory eval setting the hill climb chose; edited in the file"),
];

use Applies::{Now, NextModelCall as Call, NextSession as Next};
use FieldKind::*;
use Section::*;

const MODES: &[&str] = &["confirm", "yolo", "human", "refuse"];
const FORMATS: &[&str] = &["tools", "text"];
const FINISHES: &[&str] = &["reply", "submit"];
const DEFER: &[&str] = &["auto", "always", "never"];
const ENV_KINDS: &[&str] = &["local", "docker"];
const GUARD_MODES: &[&str] = &["block", "ask", "off"];
const REQUIREMENT_CHECKS: &[&str] = &["auto", "off", "prompt", "message", "short"];
const CHECK_THINKING: &[&str] = &["on", "first_off", "off"];
const CHECK_WORDING: &[&str] = &["probe", "nearest", "unrun", "mirror", "count", "count_new", "changed_only", "changed_names", "changed_listed"];
const KINDS: &[&str] = &["anthropic", "openai", "replay"];
const AUTHS: &[&str] = &["auto", "api_key", "claude_code"];
const EFFORTS: &[&str] = &["low", "medium", "high", "xhigh", "max"];
const ALL_EFFORTS: &[&str] = &["default", "none", "minimal", "low", "medium", "high", "xhigh", "max"];

/// Builds one `SettingSpec`; keeps the table to one line per setting.
macro_rules! s {
    ($path:expr, $section:expr, $label:expr, $help:expr, $kind:expr, $applies:expr) => {
        SettingSpec { path: $path, section: $section, label: $label, help: $help, kind: $kind, applies: $applies }
    };
}

const MODELS_AND_PROVIDERS: &[SettingSpec] = &[
    s!("model", Models, "Default model", "The provider/model used when none is chosen on the command line.", Model, Call),
    s!("effort", Models, "Effort", "How much the model thinks, sent in the field its maker reads. A level the model does not take is sent as the nearest level below it. Empty or default sends nothing.", Choice(ALL_EFFORTS), Call),
    s!("models", Models, "Model list", "Extra provider/model strings offered in the model pickers.", List, Call),
    s!("models.*.provider", Models, "Provider", "The provider this named model uses: a name under [providers], such as anthropic or local.", Text, Call),
    s!("models.*.model", Models, "Model", "The model id sent to the provider.", Model, Call),
    s!("models.*.label", Models, "Label", "The name shown in pickers.", Text, Call),
    s!("providers.*.kind", Providers, "Kind", "The wire format: anthropic, openai (any OpenAI compatible server) or replay.", Choice(KINDS), Call),
    s!("providers.*.base_url", Providers, "Base URL", "The server address, such as http://localhost:8080/v1.", Url, Call),
    s!("providers.*.auth", Providers, "Auth", "Anthropic only: auto, api_key or claude_code.", Choice(AUTHS), Call),
    s!("providers.*.api_key_env", Providers, "API key variable", "The environment variable that holds the key. Preferred over api_key.", Text, Call),
    s!("providers.*.api_key", Providers, "API key", "The key itself, saved as plain text in the config file.", Secret, Call),
    s!("providers.*.headers", Providers, "Headers", "Extra request headers as name=value pairs.", Map, Call),
    s!("providers.*.max_tokens", Providers, "Max tokens", "The most tokens a reply may have.", Integer { min: 1, max: 1_000_000 }, Call),
    s!("providers.*.temperature", Providers, "Temperature", "Only sent when set. Current Claude models reject any value but the default.", Float { min: 0.0, max: 2.0 }, Call),
    s!("providers.*.effort", Providers, "Effort", "Anthropic only: output_config.effort.", Choice(EFFORTS), Call),
    s!("providers.*.input_cost_per_mtok", Providers, "Input cost", "Dollars per million input tokens, for models not in the price table.", Float { min: 0.0, max: 100_000.0 }, Call),
    s!("providers.*.output_cost_per_mtok", Providers, "Output cost", "Dollars per million output tokens, for models not in the price table.", Float { min: 0.0, max: 100_000.0 }, Call),
    s!("providers.*.extra_body", Providers, "Extra body", "Extra JSON fields merged into every request, as name=value pairs.", Map, Call),
    s!("providers.*.replay_file", Providers, "Replay file", "Replay only: a JSON file of scripted replies.", Text, Call),
    s!("providers.*.max_retries", Providers, "Max retries", "How many times a failed call is tried again.", Integer { min: 0, max: 100 }, Call),
    s!("providers.*.context_window", Providers, "Context window", "Tokens. The model's window, used instead of asking the server.", Integer { min: 0, max: 100_000_000 }, Call),
    s!("providers.*.stream", Providers, "Stream", "OpenAI compatible servers: stream the reply so Ctrl+C stops generation.", Toggle, Call),
    s!("providers.*.send_reasoning", Providers, "Send reasoning back", "OpenAI compatible servers: send each reply's reasoning text back, so the server's prompt cache covers the whole history.", Toggle, Call),
    s!("providers.*.reasoning_history", Providers, "Reasoning history", "OpenAI compatible servers: send reasoning text back with only the last N replies. Empty sends it with every reply.", Integer { min: 0, max: 100_000 }, Call),
    s!("providers.*.reasoning_floor_tokens", Providers, "Reasoning floor", "OpenAI compatible servers: older replies lose their reasoning text in batches, once this many tokens of it can go. Empty sends it with every reply.", Integer { min: 0, max: 10_000_000 }, Call),
    s!("providers.*.reasoning_floor_keep", Providers, "Reasoning floor keeps", "With the reasoning floor: the last replies that always keep their reasoning (default 2).", Integer { min: 0, max: 1000 }, Call),
    s!("providers.*.reasoning_floor_elide_chars", Providers, "Shorten old calls", "With the reasoning floor: a tool call argument longer than this many characters, in a reply before the floor, keeps only its first line. Empty sends it whole.", Integer { min: 0, max: 10_000_000 }, Call),
    s!("providers.*.thinking", Providers, "Thinking", "Qwen style templates: on, off, or first (think only on the first request of a turn). Empty leaves it to the server.", Text, Call),
    s!("providers.*.reply_limit", Providers, "Reply limit", "OpenAI compatible servers: max_tokens for an ordinary reply. A reply cut at it is asked again once with the normal limit. Empty or 0 means no reply limit. Off when thinking is off.", Integer { min: 0, max: 1_000_000 }, Call),
    s!("providers.*.reply_limit_resend", Providers, "Reply limit resend", "thinking_off (the default) or thinking_on: how the reply after a cut is asked for.", Text, Call),
    s!("providers.*.cache_keeps", Providers, "Cache keeps", "one or many: whether the server keeps a conversation's prompt cache while another conversation runs. Empty chooses from the server. Decides the context of a read only sub agent.", Choice(crate::models::sub_agent::CACHE_KEEPS), Call),
    s!("providers.*.reasoning_budget", Providers, "Reasoning budget", "OpenAI compatible servers: the most reasoning tokens one reply may spend. The server ends the thinking at it inside the same reply. Must be below max_tokens. Empty or 0 sends nothing.", Integer { min: 0, max: 1_000_000 }, Call),
    s!("providers.*.reasoning_budget_after_change", Providers, "Reasoning budget after a change", "The reasoning budget once the current turn has changed a file, in place of the reasoning budget. Must be below max_tokens. Empty or 0 keeps the reasoning budget.", Integer { min: 0, max: 1_000_000 }, Call),
    s!("providers.*.reasoning_budget_field", Providers, "Reasoning budget field", "The request field that carries the reasoning budget: thinking_budget (NInfer, the default) or thinking_token_budget (vLLM).", Text, Call),
    s!("providers.*.preserve_thinking", Providers, "Preserve thinking", "OpenAI compatible servers: ask the chat template to keep earlier turns' reasoning. On by default for a server on this machine.", Toggle, Call),
];

const COMPACTION_AND_MCP: &[SettingSpec] = &[
    s!("compaction.enabled", Compaction, "Enabled", "Compact the history when it nears the context window.", Toggle, Now),
    s!("compaction.context_window", Compaction, "Context window", "Tokens. 0 asks the provider, then a built in table.", Integer { min: 0, max: 100_000_000 }, Now),
    s!("compaction.trigger_ratio", Compaction, "Trigger", "Compact when the request passes this share of the window.", Percent, Now),
    s!("compaction.target_ratio", Compaction, "Target", "A mask pass that leaves more than this share is followed by a summary.", Percent, Now),
    s!("compaction.protect_recent_ratio", Compaction, "Protect recent", "The newest outputs worth this share of the window are never masked. Empty is 10% for the Anthropic provider and 20% for the others.", Percent, Now),
    s!("compaction.protect_recent_max", Compaction, "Protect recent max", "Tokens. The protected outputs are never more than this.", Integer { min: 0, max: 100_000_000 }, Now),
    s!("compaction.min_reclaim_ratio", Compaction, "Minimum reclaim", "A mask pass must free this share of the window or it masks nothing.", Percent, Now),
    s!("compaction.min_reclaim_max", Compaction, "Minimum reclaim max", "Tokens. The minimum to free is never more than this.", Integer { min: 0, max: 100_000_000 }, Now),
    s!("compaction.keep_recent_ratio", Compaction, "Keep recent", "The newest turns worth this share of the window are kept word for word.", Percent, Now),
    s!("compaction.keep_first_ratio", Compaction, "Keep first", "A mask pass and the summary after it never change the first part of the history worth this share of the window, so the request after them reads that part from the prompt cache. 0 is off. Empty is 28% for the Anthropic provider and off for the others.", Percent, Now),
    s!("compaction.keep_first_max", Compaction, "Keep first max", "Tokens. The kept first part is never more than this.", Integer { min: 0, max: 100_000_000 }, Now),
    s!("compaction.mask_min_chars", Compaction, "Mask minimum", "Outputs shorter than this many characters are never masked.", Integer { min: 0, max: 10_000_000 }, Now),
    s!("compaction.max_context_tokens", Compaction, "Working window cap", "Tokens. Compact as if the window were at most this size, so a long session stays fast. 0 is no cap.", Integer { min: 0, max: 100_000_000 }, Now),
    s!("mcp.enabled", Mcp, "Enabled", "Start MCP servers.", Toggle, Next),
    s!("mcp.only", Mcp, "Only", "Start only these servers. Empty means every server found.", List, Next),
    s!("mcp.disabled", Mcp, "Disabled", "Never start these servers.", List, Next),
    s!("mcp.startup_timeout_seconds", Mcp, "Startup timeout", "Seconds to wait for a server to start.", Integer { min: 1, max: 3600 }, Next),
    s!("mcp.call_timeout_seconds", Mcp, "Call timeout", "Seconds to wait for a tool call.", Integer { min: 1, max: 86_400 }, Next),
    s!("mcp.defer_tools", Mcp, "Defer tools", "Send MCP tools by name only, behind tool_search.", Choice(DEFER), Next),
    s!("mcp.defer_ratio", Mcp, "Defer ratio", "The share of the context window the definitions may take before auto defers them.", Percent, Next),
];

const BEHAVIOR_AND_DISPLAY: &[SettingSpec] = &[
    s!("mode", Behavior, "Mode", "confirm asks before actions, yolo runs everything, human types the commands, refuse refuses every command without asking.", Choice(MODES), Now),
    s!("step_limit", Behavior, "Step limit", "Stop after this many steps. 0 means no limit.", Integer { min: 0, max: 1_000_000 }, Now),
    s!("cost_limit", Behavior, "Cost limit", "Stop after this many dollars. 0 means no limit.", Float { min: 0.0, max: 1_000_000.0 }, Now),
    s!("wall_time_limit_seconds", Behavior, "Time limit", "Stop after this many seconds. 0 means no limit.", Integer { min: 0, max: 31_536_000 }, Now),
    s!("max_consecutive_format_errors", Behavior, "Format error limit", "Stop after this many replies in a row that cannot be parsed.", Integer { min: 1, max: 1000 }, Now),
    s!("edit_tool", Behavior, "Edit tool", "Offer an edit tool beside bash: an exact text replacement that keeps line endings and encoding.", Toggle, Next),
    s!("edit_tool_append_hint", Behavior, "Edit tool append hint", "The edit tool description also says to add lines at the end of a file with bash.", Toggle, Next),
    s!("tools.disabled", Behavior, "Disabled tools", "Never offer these built in tools: bash, edit, tool_search, recall, remember or task.", List, Next),
    s!("compact_empty_result", Behavior, "Short empty results", "A command result with return code 0 and no output is sent as one short line.", Toggle, Next),
    s!("text_tool_call_check", Behavior, "Resend written tool calls", "A reply whose text holds a tool call written as markup is sent back instead of ending the turn.", Toggle, Next),
    s!("repeat_notice_after", Behavior, "Repeat notice", "After this many replies in a row run the same short command, the result says independent commands can go in one reply. 0 is off.", Integer { min: 0, max: 1000 }, Next),
    s!("batch_commands", Behavior, "Several commands per reply", "Ask the model to send commands that do not depend on each other, and the edits it already knows, in one reply.", Toggle, Next),
    s!("windows_temp_note", Behavior, "Windows temp folder note", "On Windows, tell the model that Windows programs do not see Git Bash's /tmp.", Toggle, Next),
    s!("scratch_folder", Behavior, "Scratch folder", "Give each session a folder beside its session file for helper scripts and backups.", Toggle, Next),
    s!("test_failure_note", Behavior, "Test failure note", "Ask the model to read a test failure in one command instead of rerunning the tests with another filter.", Toggle, Next),
    s!("output_spill", Behavior, "Save long output", "Save a command output over 10,000 characters to a file and show the model where it is.", Toggle, Next),
    s!("hooks.enabled", Behavior, "Hooks", "Run the hooks in the config files. Off, no hook runs.", Toggle, Next),
    s!("hooks.max_stop_blocks", Behavior, "Stop hook blocks", "How many times in a row stop hooks may hold one turn open.", Integer { min: 0, max: 100 }, Next),
    s!("hooks.output_limit_chars", Behavior, "Hook text limit", "The most hook text one event adds to the model's context, in characters.", Integer { min: 200, max: 1000000 }, Next),
    s!("finish_check", Behavior, "Finish check", "When the agent replies right after changing files, ask it once to run the check that proves the change.", Toggle, Next),
    s!("requirement_check", Behavior, "Requirement check", "auto (off for the Anthropic provider, short for the others), off, prompt (one line in the system prompt), message (one short message before the final reply to a request with a list of five or more requirements) or short (one short message before the final reply of a short turn that changed files).", Choice(REQUIREMENT_CHECKS), Next),
    s!("requirement_check_max_requests", Behavior, "Short turn size", "With requirement_check = short: the most model calls a turn may use for the message to be sent.", Integer { min: 1, max: 1000 }, Next),
    s!("requirement_check_wording", Behavior, "Short turn check wording", "With requirement_check = short: probe asks for inputs the examples do not show; nearest asks for one command that runs them and to treat an unsettled input like the nearest named one; unrun asks the same for inputs not run yet; mirror also asks for each named invalid input repeated in every other part of the input; count also asks for five invalid inputs the request does not name; count_new sends count when the turn created a source file and nearest otherwise; changed_only sends nearest when the turn created a source file and otherwise allows a fix only in a file the turn already changed; changed_names is changed_only and also asks to compare every name the request spells out; changed_listed is changed_only followed by the test names the turn added, when it added any.", Choice(CHECK_WORDING), Next),
    s!("requirement_check_thinking", Behavior, "Think after the short turn check", "With requirement_check = short: on, first_off (the reply right after the message without thinking) or off (every reply until the turn ends without thinking).", Choice(CHECK_THINKING), Next),
    s!("requirement_check_code_only", Behavior, "Short turn check on code only", "With requirement_check = short: send the message only when the turn changed a source code file.", Toggle, Next),
    s!("confirm_exit", Behavior, "Confirm exit", "Ask for a follow up task when the agent submits.", Toggle, Now),
    s!("keep_open", Behavior, "Keep open", "An empty line at a prompt asks again instead of ending the run.", Toggle, Now),
    s!("whitelist_actions", Behavior, "Whitelist", "Regexes. A command that starts with a match runs without asking.", List, Now),
    s!("action_format", Behavior, "Action format", "tools uses native tool calls; text uses one fenced code block per reply.", Choice(FORMATS), Next),
    s!("finish", Behavior, "Finish", "reply ends a turn on a reply with no command; submit needs the submit command.", Choice(FINISHES), Next),
    s!("fullscreen", Display, "Fullscreen", "Open on the alternate screen with a scrollable transcript.", Toggle, Next),
    s!("banner", Display, "Banner", "Draw the UMBRA banner when a run starts.", Toggle, Now),
    s!("status_bar", Display, "Status bar", "Draw the status bar under the output.", Toggle, Now),
    s!("verbose", Display, "Verbose", "Print every detail of the run.", Toggle, Now),
    s!("mouse", Display, "Mouse", "Mouse reporting in the fullscreen view. Off, the terminal selects text itself.", Toggle, Next),
    s!("syntax_highlight", Display, "Syntax colors", "Color the code in fenced code blocks by its language.", Toggle, Now),
    s!("updates.check", Display, "Check for updates", "Look for a newer Umbra release when a session starts.", Toggle, Next),
    s!("updates.interval_hours", Display, "Update check interval", "Hours between two checks for a newer release.", Integer { min: 1, max: 8760 }, Next),
    s!("sessions.auto_title", Display, "Automatic titles", "Ask the model for a session title and summary after the first turn.", Toggle, Now),
    s!("sessions.save", Display, "Save sessions", "Write each session to disk, so it can be listed and resumed. Off, nothing of the conversation is kept.", Toggle, Next),
    s!("usage.enabled", Display, "Usage bar", "Show the weekly usage bar for a Claude login.", Toggle, Now),
    s!("telemetry.enabled", Display, "Usage statistics", "Send anonymous usage statistics: which commands and tools are used and how often they fail. Never prompts, code or paths.", Toggle, Next),
];

const ENVIRONMENT_AND_DISCOVERY: &[SettingSpec] = &[
    s!("environment.kind", Environment, "Kind", "Where commands run: local or docker.", Choice(ENV_KINDS), Next),
    s!("environment.cwd", Environment, "Working directory", "Empty means the folder Umbra started in (local) or / (docker).", Text, Next),
    s!("environment.timeout", Environment, "Timeout", "Seconds before a command is killed.", Integer { min: 1, max: 86_400 }, Next),
    s!("environment.shell", Environment, "Shell", "The program and flags that run a command string. Empty means bash.", List, Next),
    s!("environment.env", Environment, "Variables", "Extra environment variables for every command, as name=value pairs.", Map, Next),
    s!("environment.image", Environment, "Docker image", "The image for docker.", Text, Next),
    s!("environment.docker_executable", Environment, "Docker program", "The docker command to run.", Text, Next),
    s!("environment.run_args", Environment, "Docker run args", "Arguments passed to docker run.", List, Next),
    s!("environment.forward_env", Environment, "Forwarded variables", "Host variables copied into the container when set.", List, Next),
    s!("environment.max_timeout", Environment, "Maximum timeout", "The most seconds the model may give one command with the bash timeout argument.", Integer { min: 1, max: 86_400 }, Next),
    s!("environment.persistent_shell", Environment, "Persistent shell", "Local bash: the working directory and exported variables carry over from one command to the next.", Toggle, Next),
    s!("environment.workspace_guard", Environment, "Workspace guard", "Keeps commands inside the folder Umbra started in. A command naming a path outside it: off runs it (the default), block does not run it, ask asks in confirm mode.", Choice(GUARD_MODES), Next),
    s!("environment.output_limit_chars", Environment, "Output limit", "The most characters of a command's output the model sees, half from each end. Empty is 20000 for the Anthropic provider and 10000 for the others.", Integer { min: 1_000, max: 1_000_000 }, Next),
    s!("environment.show_cwd", Environment, "Show the shell directory", "Local: a command result names the shell's folder when it is below the working directory.", Toggle, Next),
    s!("environment.change_summary", Environment, "List changed files", "Local: a command result lists the files the command changed, with lines changed and line ending changes.", Toggle, Next),
    s!("environment.unseen_text_check", Environment, "Flag unseen non ASCII text", "Local: a changed file's entry names new non ASCII text that appears nowhere in the task, the file before or any output.", Toggle, Next),
    s!("environment.change_summary_skip_appends", Environment, "Skip plain appends", "Local: the changed list leaves out a file the command only appended lines to with >> and names.", Toggle, Next),
    s!("environment.command_file", Environment, "Run commands from a file", "Local bash: each command is written to a script file in the temp folder and the shell runs the file, so long commands and backslashes arrive whole.", Toggle, Next),
    s!("environment.output_code_page", Environment, "Read output in the code page", "Local, Windows: a line of command output that is not UTF-8 is read in the system's ANSI code page, so letters a program printed in that code page reach the model instead of replacement characters.", Toggle, Next),
    s!("environment.allowed_paths", Environment, "Allowed paths", "Folders the workspace guard allows besides the working directory.", List, Next),
    s!("sources.*", Discovery, "Source", "Read the files of this other harness.", Toggle, Next),
    s!("instructions.enabled", Discovery, "Instructions", "Read CLAUDE.md, AGENTS.md and similar files.", Toggle, Next),
    s!("instructions.max_bytes", Discovery, "Instructions budget", "Stop adding instruction files after this many bytes.", Integer { min: 0, max: 1_000_000_000 }, Next),
    s!("instructions.extra_files", Discovery, "Extra instruction files", "More files to always include.", List, Next),
    s!("skills.enabled", Discovery, "Skills", "Load Agent Skills.", Toggle, Next),
    s!("skills.extra_paths", Discovery, "Extra skill folders", "More folders that hold skill folders.", List, Next),
    s!("skills.disabled", Discovery, "Disabled skills", "Skill names to leave out.", List, Next),
    s!("commands.enabled", Discovery, "Commands", "Load custom slash commands.", Toggle, Next),
];

const INJECT_WHEN: &[&str] = &["off", "session_start", "every_user_message"];
const AUTO_OFF: &[&str] = &["auto", "off"];
const EXTRACT: &[&str] = &["off", "on_close"];
const MEMORY_SCOPES: &[&str] = &["project_then_global", "project", "all"];
const TOOL_RESULTS: &[&str] = &["none", "head_tail_600", "whole"];

/// Memory between sessions. The settings the memory eval's hill climb chose between and that a
/// person has no reason to change are in `EXCLUDED`.
const MEMORY: &[SettingSpec] = &[
    s!("memory.enabled", Behavior, "Memory", "Keep earlier sessions in a searchable store and add what matches each message to it. On by default.", Toggle, Next),
    s!("memory.store", Behavior, "Memory store", "The store file. Empty is ~/.umbra/memory/memory.rdb.", Text, Next),
    s!("memory.inject", Behavior, "Memory delivery", "When the harness adds a memory block: off, at the first message, or at every message.", Choice(INJECT_WHEN), Next),
    s!("memory.inject_budget_tokens", Behavior, "Memory budget", "Tokens. The most one memory block holds.", Integer { min: 0, max: 100_000 }, Next),
    s!("memory.min_confidence", Behavior, "Memory threshold", "Items scored under this are left out, so a search with no good answer adds nothing.", Float { min: 0.0, max: 1.0 }, Next),
    s!("memory.pinned_chars", Behavior, "Pinned notes", "Characters of preference and convention notes shown at the start of a session.", Integer { min: 0, max: 100_000 }, Next),
    s!("memory.vectors", Behavior, "Memory vectors", "auto searches by meaning too when the embedding model is installed; off searches keywords only.", Choice(AUTO_OFF), Next),
    s!("memory.rerank", Behavior, "Memory rerank", "auto reranks with the cross encoder when it is installed.", Choice(AUTO_OFF), Next),
    s!("memory.extract", Behavior, "Memory notes pass", "on_close spends one model call when a session ends to write candidate notes.", Choice(EXTRACT), Next),
    s!("memory.rule_check", Behavior, "Memory rule check", "One short model call per new preference or convention note keeps it pinned only when it is a standing rule.", Toggle, Next),
    s!("memory.scope", Behavior, "Memory scope", "Which projects a search reads.", Choice(MEMORY_SCOPES), Next),
    s!("memory.index_tool_results", Behavior, "Memory tool results", "How much of a command's output is stored.", Choice(TOOL_RESULTS), Next),
    s!("memory.recall_tool", Behavior, "Recall tool", "Offer the recall tool, which searches earlier sessions.", Toggle, Next),
    s!("memory.remember_tool", Behavior, "Remember tool", "Offer the remember tool, which saves a note.", Toggle, Next),
];

/// Plan mode. Planning itself starts with /plan or --plan; these settings say how it behaves.
const PLAN: &[SettingSpec] = &[
    s!("plan.guard", Behavior, "Plan guard", "enforce refuses edits and commands that write while planning and reports files changed anyway; prompt only asks the model.", Choice(crate::models::plan::PLAN_GUARDS), Next),
];

/// Sub agents: the `task` tool and its limits.
const AGENTS: &[SettingSpec] = &[
    s!("agents.enabled", Behavior, "Sub agents", "Offer the task tool, which runs a sub task in a separate context and returns only its report.", Toggle, Next),
    s!("agents.context", Behavior, "Sub agent context", "auto chooses from the provider; inherit starts a sub agent with a copy of the conversation; fresh starts it with only a brief.", Choice(crate::models::sub_agent::CONTEXT_CHOICES), Next),
    s!("agents.report_chars", Behavior, "Report length", "Characters of a sub agent's report kept in its result.", Integer { min: 200, max: 1_000_000 }, Next),
    s!("agents.excerpt_chars", Behavior, "Excerpt length", "Characters of file lines copied for the places a report cites. 0 copies none.", Integer { min: 0, max: 1_000_000 }, Next),
    s!("agents.brief_request", Behavior, "Brief holds the request", "A sub agent with a fresh context gets the person's messages of the turn as background.", Toggle, Next),
    s!("agents.brief_read_less", Behavior, "Fresh brief reads less", "A sub agent with a fresh start is told to read only what the task needs, pulling out the lines that matter with shell commands before reading a whole file.", Toggle, Next),
    s!("agents.directive_place", Behavior, "Inherited directive place", "Where a sub agent that starts with a copy of the conversation reads its task. result puts it in the result of its own task call; message puts a short result there and the task in a user message after it.", Choice(crate::models::sub_agent::DIRECTIVE_PLACES), Next),
    s!("agents.tool_wording", Behavior, "Task tool wording", "default is the short description; use_list adds a list of when to use the tool; self_list adds a list of when to do the work yourself; short is the first sentence alone.", Choice(crate::models::sub_agent::TOOL_WORDINGS), Next),
    s!("agents.explore.steps", Behavior, "Explore steps", "The most requests a read only sub agent makes.", Integer { min: 1, max: 10_000 }, Next),
    s!("agents.general.steps", Behavior, "General steps", "The most requests a sub agent that may change files makes.", Integer { min: 1, max: 10_000 }, Next),
];

const IMAGES_AND_TEMPLATES: &[SettingSpec] = &[
    s!("images.max_long_edge", Images, "Long edge", "Pixels. Larger images are scaled down. 0 never scales.", Integer { min: 0, max: 100_000 }, Now),
    s!("images.max_bytes", Images, "Largest image", "Bytes of base64 text. Larger images are refused.", Integer { min: 0, max: 2_000_000_000 }, Now),
    s!("images.detect_paths", Images, "Detect paths", "Attach image files named in a task or comment.", Toggle, Now),
    s!("images.keep", Images, "Keep images", "session keeps an image in the history and in the saved session; turn never saves it and removes it from the history when its turn ends.", Choice(crate::models::config::IMAGE_KEEP_CHOICES), Now),
    s!("templates.*", Templates, "Template", "A template file or text. Empty means the built in template.", Text, Next),
];

/// Every editable setting, in the order the modal lists them.
pub fn settings() -> &'static [SettingSpec] {
    static ALL: std::sync::OnceLock<Vec<SettingSpec>> = std::sync::OnceLock::new();
    ALL.get_or_init(|| [MODELS_AND_PROVIDERS, COMPACTION_AND_MCP, BEHAVIOR_AND_DISPLAY, MEMORY, PLAN, AGENTS, ENVIRONMENT_AND_DISCOVERY, IMAGES_AND_TEMPLATES].concat())
}

/// Returns true when a spec path, which may contain `*` segments, matches a concrete path.
/// @param pattern - the spec path, such as `providers.*.base_url`
/// @param path - a concrete path, such as `providers.local.base_url`
fn path_matches(pattern: &str, path: &str) -> bool {
    let (mut a, mut b) = (pattern.split('.'), path.split('.'));
    loop {
        match (a.next(), b.next()) {
            (None, None) => return true,
            (Some("*"), Some(_)) => {}
            (Some(x), Some(y)) if x == y => {}
            _ => return false,
        }
    }
}

/// Finds the spec for a concrete path, matching `*` against any table name.
/// @param path - the config path, such as `providers.local.base_url`
pub fn spec_for(path: &str) -> Option<&'static SettingSpec> {
    settings().iter().find(|spec| spec.path == path).or_else(|| settings().iter().find(|spec| spec.path.contains('*') && path_matches(spec.path, path)))
}

/// Lists the settings of one section, in table order.
/// @param section - the section to list
pub fn in_section(section: Section) -> Vec<&'static SettingSpec> {
    settings().iter().filter(|spec| spec.section == section).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::config::UmbraConfig;

    /// Collects every leaf path of a TOML value. Tables recurse, except `environment.env`;
    /// arrays and empty tables count as one leaf.
    fn leaf_paths(prefix: &str, value: &toml::Value, out: &mut Vec<String>) {
        match value {
            toml::Value::Table(table) if !table.is_empty() && prefix != "environment.env" => {
                for (key, child) in table {
                    let path = if prefix.is_empty() { key.clone() } else { format!("{prefix}.{key}") };
                    leaf_paths(&path, child, out);
                }
            }
            _ => out.push(prefix.to_string()),
        }
    }

    /// Returns every leaf path of the default config.
    fn default_paths() -> Vec<String> {
        let mut config = UmbraConfig::default();
        // Settings that are unset by default, and chosen by provider kind, still have a key.
        config.compaction.keep_first_ratio = Some(0.0);
        config.compaction.protect_recent_ratio = Some(0.0);
        config.environment.output_limit_chars = Some(0);
        let value = toml::Value::try_from(config).unwrap();
        let mut paths = Vec::new();
        leaf_paths("", &value, &mut paths);
        paths
    }

    /// Returns true when a path is excluded, directly or through a parent.
    fn is_excluded(path: &str) -> bool {
        EXCLUDED.iter().any(|(prefix, _)| path == *prefix || path.starts_with(&format!("{prefix}.")))
    }

    /// Fails when a default config key has no spec and no exclusion.
    #[test]
    fn every_config_key_has_a_spec_or_an_exclusion() {
        let missing: Vec<String> = default_paths().into_iter().filter(|p| spec_for(p).is_none() && !is_excluded(p)).collect();
        assert!(missing.is_empty(), "config keys with no SettingSpec and no EXCLUDED entry: {missing:?}");
    }

    /// Fails when a spec names a path that is not in the config (a typo).
    #[test]
    fn every_spec_path_is_a_real_config_path() {
        let known = default_paths();
        let bad: Vec<&str> = settings().iter().map(|s| s.path).filter(|p| !p.contains('*') && !known.iter().any(|k| k == p)).collect();
        assert!(bad.is_empty(), "spec paths that are not config keys: {bad:?}");
    }

    /// Wildcard paths resolve and sections list their settings.
    #[test]
    fn wildcards_and_sections_resolve() {
        assert_eq!(spec_for("providers.local.base_url").unwrap().kind, FieldKind::Url);
        assert!(spec_for("providers.local.nothing").is_none());
        assert!(in_section(Section::Compaction).iter().any(|s| s.path == "compaction.trigger_ratio"));
        assert_eq!(Section::ALL.len(), 10);
    }
}
