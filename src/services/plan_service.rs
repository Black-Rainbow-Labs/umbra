//! Plan mode: the messages a planning session sends, saving the plan, approval, the reminders that
//! send the plan again during the work, and the `plan` tool that keeps a step list.
//!
//! Free functions over `PlanInfo`, the state saved in the session file. A reply with no command
//! ends the turn in plan mode as it does everywhere else: while planning, that reply is the plan.

use std::path::Path;

use serde_json::{json, Value};

use super::providers::ToolSpec;
use super::tool_search_service::BUILTIN_SERVER;
use crate::models::action::Observation;
use crate::models::context::McpTool;
use crate::models::plan::{PlanConfig, PlanInfo, PlanPhase, PlanStep};
use crate::repositories::plan_repository::{plan_path, read_plan, write_plan};

/// The approval Umbra sends when a plan approves itself, the same text the eval's approval phase sends.
pub const APPROVAL_TEXT: &str = "The plan is approved. Carry it out.";

/// The `plan` tool's name.
pub const PLAN_TOOL_NAME: &str = "plan";

/// The `interrupt_type` of every message plan mode adds.
pub const PLAN_MESSAGE_TYPE: &str = "PlanMode";

/// Starts planning for a request and returns the message sent after it.
/// @param info - the session's plan state
/// @param request - the request as the person typed it
/// @param config - the `[plan]` settings
pub fn enter_planning(info: &mut PlanInfo, request: &str, config: &PlanConfig) -> String {
    info.phase = PlanPhase::Planning;
    if !request.trim().is_empty() {
        info.request = request.to_string();
    }
    planning_message(config)
}

/// The message that starts planning: no file may change, what a plan holds, and that a reply with
/// no command ends planning.
/// @param config - the `[plan]` settings
pub fn planning_message(config: &PlanConfig) -> String {
    let guard = if config.guard == "prompt" { "" } else { " Umbra refuses edits and commands that write while you plan." };
    let steps = if config.tracking == "checklist" { "the steps in order, as a checklist with one line per step starting with `- [ ]`" } else { "the steps in order" };
    format!("Plan this request before doing it. While you plan, no file may change: read files, search, and run tests or builds as you need, but do not edit, create, move or delete anything.{guard} When you know enough, reply with the plan and no command. That reply ends planning, and the plan waits for approval. For this request, this replaces the instruction not to stop and describe a plan.\n\nThe plan says: how you read the request, and if the request or the code can be read more than one way, each reading and the question that decides between them, instead of choosing one yourself (when the request's own words answer a question, follow them and do not ask it); every requirement the request states, each with its own check; the files you will change; {steps}; and how you will check each step.")
}

/// Saves the reply that ended planning as the plan, in the session state and in the plan file
/// beside the session file, and sets `Ready`. A plan file that cannot be written leaves the plan in
/// the session state.
/// @param info - the session's plan state
/// @param reply - the reply text
/// @param trajectory - the session file
pub fn save_plan(info: &mut PlanInfo, reply: &str, trajectory: &Path) {
    info.text = reply.trim().to_string();
    info.phase = PlanPhase::Ready;
    let path = plan_path(trajectory);
    if write_plan(&path, &info.text).is_ok() {
        info.file = path.to_string_lossy().replace('\\', "/");
    }
}

/// Takes the plan file's text as the plan when the person edited the file after it was saved.
/// @param info - the session's plan state
pub fn reload_edited(info: &mut PlanInfo) {
    if info.file.is_empty() {
        return;
    }
    if let Some(text) = read_plan(Path::new(&info.file)).map(|t| t.trim().to_string()).filter(|t| !t.is_empty()) {
        info.text = text;
    }
}

/// Returns to planning with a correction to the ready plan, and returns the message sent after the
/// correction.
/// @param info - the session's plan state
pub fn revise(info: &mut PlanInfo) -> String {
    info.phase = PlanPhase::Planning;
    "You are still planning: no file may change. Revise the plan with this correction, then reply with the whole revised plan and no command.".to_string()
}

/// The line shown when a plan is ready at a terminal: how to answer it.
pub const READY_HINT: &str = "The plan is ready. /plan approve carries it out. /plan approve clear carries it out in a new context that holds only the request and the plan. A message revises it. /plan cancel leaves plan mode. /plan edit names the plan file; an edited file is the plan that gets approved.";

/// Approves the plan: sets `Executing` and returns the approval message. With `clear` the message
/// carries the plan, because the conversation that wrote it is left behind.
/// @param info - the session's plan state
/// @param text - what the person sent with the approval, or "" for the plain approval
/// @param clear - true when approval starts a new context
pub fn approve(info: &mut PlanInfo, text: &str, clear: bool) -> String {
    info.phase = PlanPhase::Executing;
    let text = if text.trim().is_empty() { APPROVAL_TEXT } else { text };
    if clear {
        format!("This is the plan you wrote for the request, after reading the code:\n\n{}\n\n{text}\n\n{APPROVAL_NOTE}", info.text)
    } else {
        format!("{text}\n\n{APPROVAL_NOTE}")
    }
}

/// What every approval adds after the person's message: their message outranks the plan, the
/// files a step depends on are read again, and nothing made for the work stays in the project.
pub const APPROVAL_NOTE: &str = "Where this message or the project's documents differ from your plan, follow them, not the plan. This approval settles every question the plan left open: where this message does not answer one, follow the request's wording, or else your plan's default, and do the work. Before you change a file, read again the code and documents the step depends on. When you finish, leave no backup copies or helper files in the project.";

/// Returns true when tracking sends the plan again during the work.
/// @param config - the `[plan]` settings
pub fn tracking_on(config: &PlanConfig) -> bool {
    config.tracking == "tool" || config.tracking == "checklist"
}

/// The plan sent again before a model call, or None when nothing is due: tracking must be on, the
/// session must be doing the work of an approved plan (or, with the tool, have a step list), and
/// `remind_every` requests must have passed since the last one.
/// @param info - the session's plan state
/// @param config - the `[plan]` settings
/// @param requests_since - model requests since the approval or the last reminder
pub fn reminder(info: &PlanInfo, config: &PlanConfig, requests_since: u32) -> Option<String> {
    if !tracking_on(config) || requests_since < config.remind_every.max(1) || info.phase == PlanPhase::Planning {
        return None;
    }
    let closing = "In your next reply, say in one line which steps are done, and send the command for the next step. Do not reply without a command until every step is done and checked.";
    if config.tracking == "tool" && !info.steps.is_empty() {
        return Some(format!("Your step list:\n{}\n\nKeep it current with the plan tool as you work. {closing}", steps_text(&info.steps)));
    }
    (info.phase == PlanPhase::Executing && !info.text.is_empty()).then(|| format!("The approved plan again, so you keep to it:\n\n{}\n\n{closing}", info.text))
}

/// The plan sent after a compaction, so the shorter context still holds it, or None.
/// @param info - the session's plan state
pub fn after_compaction(info: &PlanInfo) -> Option<String> {
    match info.phase {
        PlanPhase::Executing | PlanPhase::Ready if !info.text.is_empty() => Some(format!("The approved plan, kept through the compaction:\n\n{}", info.text)),
        _ if !info.steps.is_empty() => Some(format!("Your step list, kept through the compaction:\n{}", steps_text(&info.steps))),
        _ => None,
    }
}

/// Reads the `- [ ]` and `- [x]` lines of a checklist plan as steps.
/// @param text - the plan
pub fn checklist_steps(text: &str) -> Vec<PlanStep> {
    text.lines().filter_map(|line| {
        let line = line.trim_start();
        let (status, rest) = if let Some(rest) = line.strip_prefix("- [ ]") { ("pending", rest) } else { ("done", line.strip_prefix("- [x]").or_else(|| line.strip_prefix("- [X]"))?) };
        Some(PlanStep { step: rest.trim().to_string(), status: status.into() })
    }).collect()
}

/// One line per step: number, status and text.
/// @param steps - the step list
fn steps_text(steps: &[PlanStep]) -> String {
    steps.iter().enumerate().map(|(i, s)| format!("{}. [{}] {}", i + 1, s.status, s.step)).collect::<Vec<_>>().join("\n")
}

/// The `plan` tool as an MCP tool of the `umbra` server, for the parser.
pub fn plan_tool() -> McpTool {
    McpTool { server: BUILTIN_SERVER.into(), name: PLAN_TOOL_NAME.into(), description: String::new(), input_schema: json!({}) }
}

/// Returns true for a call to the `plan` tool.
/// @param server - the action's server
/// @param tool - the action's tool name
pub fn is_plan(server: &str, tool: &str) -> bool {
    server == BUILTIN_SERVER && tool == PLAN_TOOL_NAME
}

/// The `plan` tool definition sent to the model.
pub fn plan_spec() -> ToolSpec {
    ToolSpec {
        name: PLAN_TOOL_NAME.into(),
        description: "Keep the list of steps for a task with several steps. Send the whole list each time, with each step's status: pending, doing or done. Set it when you start, and send it again when a step starts or ends. Umbra shows it and sends it back to you as you work.".into(),
        input_schema: json!({
            "type": "object",
            "properties": {
                "steps": { "type": "array", "items": { "type": "object", "properties": { "step": { "type": "string" }, "status": { "type": "string", "enum": ["pending", "doing", "done"] } }, "required": ["step", "status"] } }
            },
            "required": ["steps"]
        }),
    }
}

/// Runs a `plan` tool call: stores the step list and answers with a count.
/// @param info - the session's plan state
/// @param arguments - the call's arguments
pub fn run_plan_tool(info: &mut PlanInfo, arguments: &Value) -> Observation {
    let Some(items) = arguments["steps"].as_array() else { return Observation::failed("", "The plan tool needs `steps`, a list of objects with `step` and `status`.") };
    let steps: Vec<PlanStep> = items.iter().filter_map(|item| {
        let step = item["step"].as_str()?.trim().to_string();
        let status = item["status"].as_str().filter(|s| matches!(*s, "pending" | "doing" | "done")).unwrap_or("pending").to_string();
        (!step.is_empty()).then_some(PlanStep { step, status })
    }).collect();
    let count = |status: &str| steps.iter().filter(|s| s.status == status).count();
    let output = format!("Saved {} steps: {} done, {} doing, {} pending.", steps.len(), count("done"), count("doing"), count("pending"));
    info.steps = steps;
    Observation { output, returncode: 0, ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reminder_waits_for_the_interval_and_tracking() {
        let mut info = PlanInfo { phase: PlanPhase::Executing, text: "- [ ] one".into(), ..Default::default() };
        let mut config = PlanConfig::default();
        assert_eq!(reminder(&info, &config, 20), None);
        config.tracking = "checklist".into();
        config.remind_every = 5;
        assert_eq!(reminder(&info, &config, 4), None);
        assert!(reminder(&info, &config, 5).unwrap().contains("- [ ] one"));
        info.phase = PlanPhase::Planning;
        assert_eq!(reminder(&info, &config, 5), None);
    }

    #[test]
    fn the_plan_tool_keeps_the_steps() {
        let mut info = PlanInfo::default();
        let out = run_plan_tool(&mut info, &json!({"steps": [{"step": "read", "status": "done"}, {"step": "fix", "status": "doing"}]}));
        assert_eq!(out.output, "Saved 2 steps: 1 done, 1 doing, 0 pending.");
        assert_eq!(info.steps.len(), 2);
    }

    #[test]
    fn clear_approval_carries_the_plan() {
        let mut info = PlanInfo { phase: PlanPhase::Ready, text: "the plan".into(), ..Default::default() };
        let message = approve(&mut info, "", true);
        assert!(message.contains("the plan") && message.contains(APPROVAL_TEXT) && message.ends_with(APPROVAL_NOTE));
        assert_eq!(info.phase, PlanPhase::Executing);
    }
}
