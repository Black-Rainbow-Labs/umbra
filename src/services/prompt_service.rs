//! Renders the Jinja templates that make up every message Umbra writes to the model. The
//! defaults are mini-swe-agent's `mini.yaml` (tool mode) and `mini_textbased.yaml` (text mode)
//! prompts, with sections added for instructions, skills and MCP tools.

use anyhow::{Context, Result};
use minijinja::{Environment, UndefinedBehavior};
use serde_json::{json, Value};

use crate::models::action::Observation;
use crate::models::config::{ActionFormat, Finish, TemplatesConfig};

const SYSTEM: &str = include_str!("../templates/system.jinja");
const INSTANCE_TOOLS: &str = include_str!("../templates/instance_tools.jinja");
const INSTANCE_TEXT: &str = include_str!("../templates/instance_text.jinja");
const OBSERVATION_TOOLS: &str = include_str!("../templates/observation_tools.jinja");
const OBSERVATION_TEXT: &str = include_str!("../templates/observation_text.jinja");
const FORMAT_ERROR_TOOLS: &str = include_str!("../templates/format_error_tools.jinja");
const FORMAT_ERROR_TEXT: &str = include_str!("../templates/format_error_text.jinja");
const INSTANCE_REPLY: &str = include_str!("../templates/instance_reply.jinja");
const FORMAT_ERROR_REPLY: &str = include_str!("../templates/format_error_reply.jinja");
const COMPACT_SUMMARY: &str = include_str!("../templates/compact_summary.jinja");
const COMPACT_RESUME: &str = include_str!("../templates/compact_resume.jinja");

/// The regex that finds a bash command in text mode.
pub const DEFAULT_BASH_REGEX: &str = r"(?s)```umbra_bash\s*\n(.*?)\n```";
/// The regex that finds an MCP call in text mode.
pub const DEFAULT_MCP_REGEX: &str = r"(?s)```umbra_mcp\s*\n(.*?)\n```";

/// The templates in use for a run.
#[derive(Debug, Clone)]
pub struct Templates {
    pub system: String,
    pub instance: String,
    pub observation: String,
    pub format_error: String,
    pub action_regex: String,
    /// The request for a summary when the history is compacted.
    pub compact_summary: String,
    /// The message that carries the summary into the compacted history.
    pub compact_resume: String,
}

impl Templates {
    /// Picks each template from the config, or the built in one for the action format and the
    /// finish style. The reply style gives the model the person's words as they are; the submit
    /// style keeps mini-swe-agent's issue solving prompts.
    /// @param config - the template overrides
    /// @param format - tools or text
    /// @param finish - how a turn ends
    pub fn resolve(config: &TemplatesConfig, format: ActionFormat, finish: Finish) -> Self {
        let text = format == ActionFormat::Text;
        let pick = |custom: &str, tools: &str, texts: &str| if custom.is_empty() { (if text { texts } else { tools }).to_string() } else { custom.to_string() };
        let reply = finish == Finish::Reply;
        Templates {
            system: pick(&config.system, SYSTEM, SYSTEM),
            instance: if reply { pick(&config.instance, INSTANCE_REPLY, INSTANCE_REPLY) } else { pick(&config.instance, INSTANCE_TOOLS, INSTANCE_TEXT) },
            observation: pick(&config.observation, OBSERVATION_TOOLS, OBSERVATION_TEXT),
            format_error: if reply { pick(&config.format_error, FORMAT_ERROR_REPLY, FORMAT_ERROR_REPLY) } else { pick(&config.format_error, FORMAT_ERROR_TOOLS, FORMAT_ERROR_TEXT) },
            action_regex: if config.action_regex.is_empty() { DEFAULT_BASH_REGEX.to_string() } else { config.action_regex.clone() },
            compact_summary: pick(&config.compact_summary, COMPACT_SUMMARY, COMPACT_SUMMARY),
            compact_resume: pick(&config.compact_resume, COMPACT_RESUME, COMPACT_RESUME),
        }
    }
}

/// Renders a template with strict undefined handling, so a misspelled variable is an error
/// instead of silently empty text, as in mini-swe-agent. Windows line endings in the template
/// become `\n`, because a Windows checkout gives the built in templates `\r\n` and the model
/// should get the same text on every system.
/// @param template - the template text
/// @param vars - the variables, as a JSON object
pub fn render(template: &str, vars: &Value) -> Result<String> {
    let template = template.replace("\r\n", "\n");
    let mut env = Environment::new();
    env.set_undefined_behavior(UndefinedBehavior::Strict);
    env.add_template("t", &template).context("template has a syntax error")?;
    let rendered = env.get_template("t")?.render(minijinja::Value::from(minijinja::value::Serde(vars))).context("template could not be rendered")?;
    Ok(rendered)
}

/// Renders the observation for one action.
/// @param template - the observation template
/// @param vars - the run's template variables
/// @param observation - the action's result
pub fn render_observation(template: &str, vars: &Value, observation: &Observation) -> Result<String> {
    let mut all = vars.clone();
    all["output"] = json!(observation);
    render(template, &all)
}

/// Renders a format error. Only the error fields are available, as in mini-swe-agent.
/// @param template - the format error template
/// @param error - what was wrong
/// @param finish_reason - why the model stopped
/// @param has_tool_calls - whether the reply had any tool calls
pub fn render_format_error(template: &str, error: &str, finish_reason: &str, has_tool_calls: bool) -> Result<String> {
    render(template, &json!({ "error": error, "actions": [], "finish_reason": finish_reason, "has_tool_calls": has_tool_calls }))
}

/// Facts about the machine for the prompt: `system` is `Windows`, `Linux` or `Darwin` (the
/// names Python's `platform.uname()` uses, which mini-swe-agent templates test for).
pub fn platform_vars() -> Value {
    let system = match std::env::consts::OS { "windows" => "Windows", "macos" => "Darwin", "linux" => "Linux", other => other };
    json!({ "system": system, "release": "", "version": "", "machine": std::env::consts::ARCH, "node": "" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncates_long_output_in_both_formats() {
        let long = Observation { output: "x".repeat(12_000), returncode: 0, exception_info: String::new(), images: Vec::new(), ..Default::default() };
        let text = render_observation(OBSERVATION_TEXT, &json!({}), &long).unwrap();
        assert!(text.contains("2000 characters elided"));
        let tools = render_observation(OBSERVATION_TOOLS, &json!({}), &long).unwrap();
        let parsed: Value = serde_json::from_str(&tools).unwrap();
        assert_eq!(parsed["elided_chars"], 2000);
    }

    #[test]
    fn the_output_limit_setting_sets_how_much_output_the_model_sees() {
        let long = Observation { output: "y".repeat(100_000), returncode: 0, ..Default::default() };
        let tools = render_observation(OBSERVATION_TOOLS, &json!({ "output_limit": 24_000 }), &long).unwrap();
        let parsed: Value = serde_json::from_str(&tools).unwrap();
        assert_eq!(parsed["output_head"].as_str().unwrap().len() + parsed["output_tail"].as_str().unwrap().len(), 24_000);
        assert_eq!(parsed["elided_chars"], 76_000);
        let text = render_observation(OBSERVATION_TEXT, &json!({ "output_limit": 24_000 }), &long).unwrap();
        assert!(text.contains("76000 characters elided"));
        let short = Observation { output: "z".repeat(20_000), returncode: 0, ..Default::default() };
        let whole: Value = serde_json::from_str(&render_observation(OBSERVATION_TOOLS, &json!({ "output_limit": 24_000 }), &short).unwrap()).unwrap();
        assert_eq!(whole["output"].as_str().unwrap().len(), 20_000);
        let vars = |limit: u64| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Linux", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "output_limit": limit });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        assert!(render(&reply.system, &vars(24_000)).unwrap().contains("Read a file whole with `cat`"));
        assert!(render(&reply.system, &vars(10_000)).unwrap().contains("sed -n '1,120p' file"));
    }

    #[test]
    fn the_whole_read_line_scales_with_the_output_limit_and_the_two_notes_are_off_by_default() {
        let vars = |limit: u64, notes: bool| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Windows", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "output_limit": limit, "windows_temp_note": notes, "test_failure_note": notes });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        assert!(render(&reply.system, &vars(20_000, false)).unwrap().contains("when it is under about 500 lines"));
        assert!(render(&reply.system, &vars(40_000, false)).unwrap().contains("when it is under about 1000 lines"));
        let off = render(&reply.system, &vars(10_000, false)).unwrap();
        let on = render(&reply.system, &vars(10_000, true)).unwrap();
        for line in ["cygpath -w /tmp/x.mjs", "When tests fail, read the failure in one command"] {
            assert!(on.contains(line) && !off.contains(line), "{line}");
        }
    }

    #[test]
    fn the_batch_commands_setting_adds_one_prompt_line() {
        let vars = |batch: bool| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Linux", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "batch_commands": batch });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        let line = "send the commands as several tool calls in one reply";
        assert!(render(&reply.system, &vars(true)).unwrap().contains(line));
        assert!(!render(&reply.system, &vars(false)).unwrap().contains(line));
    }

    #[test]
    fn the_requirement_check_prompt_form_adds_one_line() {
        let vars = |mode: &str| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Linux", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "requirement_check": mode });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        let line = "Before your final reply, read the request again.";
        assert!(render(&reply.system, &vars("prompt")).unwrap().contains(line));
        assert!(!render(&reply.system, &vars("off")).unwrap().contains(line));
        assert!(!render(&reply.system, &vars("message")).unwrap().contains(line));
    }

    #[test]
    fn a_run_nobody_can_answer_chooses_a_reading_instead_of_asking() {
        let vars = |unattended: bool| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Linux", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "unattended": unattended, "provider_kind": "anthropic" });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        let ask = "An unclear request: ask one short question instead of guessing.";
        let choose = "nobody can answer a question in this run. Choose the most reasonable reading";
        let unattended = render(&reply.system, &vars(true)).unwrap();
        assert!(unattended.contains(choose) && !unattended.contains(ask));
        let attended = render(&reply.system, &vars(false)).unwrap();
        assert!(attended.contains(ask) && !attended.contains(choose));
        let mut local = vars(true);
        local["provider_kind"] = json!("openai");
        let local = render(&reply.system, &local).unwrap();
        assert!(local.contains(ask) && !local.contains(choose), "the local model keeps the wording it was measured with");
    }

    #[test]
    fn the_short_thinking_paragraph_is_left_out_for_claude_models() {
        let vars = |kind: &str| json!({ "task": "x", "finish": "reply", "action_format": "tools", "system": "Linux", "release": "", "version": "", "machine": "x", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [], "provider_kind": kind });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        let line = "Keep your thinking short.";
        assert!(render(&reply.system, &vars("openai")).unwrap().contains(line));
        assert!(!render(&reply.system, &vars("anthropic")).unwrap().contains(line));
    }

    #[test]
    fn renders_the_length_branch_of_the_format_error() {
        let message = render_format_error(FORMAT_ERROR_TOOLS, "No tool calls", "length", false).unwrap();
        assert!(message.contains("output token limit"));
        let message = render_format_error(FORMAT_ERROR_TEXT, "Expected exactly 1 action, found 2.", "stop", false).unwrap();
        assert!(message.contains("Expected exactly 1 action"));
    }

    #[test]
    fn the_reply_style_sends_the_persons_words_as_they_are() {
        let vars = json!({ "task": "Hello", "finish": "reply", "action_format": "tools", "system": "Darwin", "release": "", "version": "", "machine": "arm64", "cwd": "/w", "shell": "bash", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [] });
        let reply = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Reply);
        assert_eq!(render(&reply.instance, &vars).unwrap(), "Hello");
        let system = render(&reply.system, &vars).unwrap();
        assert!(system.contains("ends your turn") && system.contains("Working directory: /w") && system.contains("sed -i ''"));
        assert!(!system.contains("COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"));
        let submit = Templates::resolve(&TemplatesConfig::default(), ActionFormat::Tools, Finish::Submit);
        assert!(render(&submit.instance, &vars).unwrap().starts_with("Please solve this issue: Hello"));
        assert!(render(&submit.system, &json!({ "action_format": "tools", "mcp_tools": [], "instructions": [], "skills": [], "mcp_instructions": [] })).unwrap().starts_with("You are a helpful assistant"));
        let error = render_format_error(&reply.format_error, "Unknown tool 'edit'.", "stop", true).unwrap();
        assert!(error.contains("Unknown tool 'edit'.") && !error.contains("COMPLETE_TASK"));
    }

    #[test]
    fn strict_mode_rejects_unknown_variables() {
        assert!(render("{{ nope }}", &json!({})).is_err());
    }
}
