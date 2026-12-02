//! Reading a hook's answer from its exit code, stdout and stderr. Exit codes have Claude Code's
//! meanings: 0 is success, 2 is a block with stderr as the reason, anything else is a hook error.
//! Stdout that is one JSON object is the answer, in Umbra's flat form or Claude Code's form. A
//! field Umbra cannot use produces a warning that names it; nothing is dropped without a message.

use serde_json::{Map, Value};

use crate::models::hook::{HookAnswer, HookDecision, HookEvent, OnError};

/// What a finished hook process produced.
#[derive(Debug, Clone, Default)]
pub struct RawOutcome {
    /// The exit code, None when the hook never exited normally.
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    /// Set when the hook could not start, timed out or was interrupted.
    pub failure: Option<String>,
}

/// Reads the answer of one hook run.
/// @param event - the event the hook ran for
/// @param name - the hook's name, for messages
/// @param raw - what the process produced
/// @param on_error - what a hook error does
pub fn read_answer(event: HookEvent, name: &str, raw: &RawOutcome, on_error: OnError) -> HookAnswer {
    if let Some(failure) = &raw.failure {
        return failed(event, name, failure.clone(), on_error);
    }
    match raw.exit_code {
        Some(0) => read_stdout(event, &raw.stdout),
        Some(2) => blocked(event, name, &raw.stderr),
        Some(code) => {
            let detail = first_line(&raw.stderr).map(|line| format!(": {line}")).unwrap_or_default();
            failed(event, name, format!("exited with code {code}{detail}"), on_error)
        }
        None => failed(event, name, "ended without an exit code".into(), on_error),
    }
}

/// The answer for a hook error. With `on_error = "block"` it is a block whose reason names the
/// failure; otherwise only the error is set.
/// @param event - the event
/// @param name - the hook's name
/// @param failure - what went wrong
/// @param on_error - what a hook error does
fn failed(event: HookEvent, name: &str, failure: String, on_error: OnError) -> HookAnswer {
    let mut answer = HookAnswer { error: Some(failure.clone()), ..Default::default() };
    if on_error == OnError::Block {
        answer.decision = Some(block_decision(event));
        answer.reason = Some(format!("The hook \"{name}\" failed ({failure}), and it is set to block when it fails."));
    }
    answer
}

/// The answer for exit code 2: a block with stderr as the reason.
/// @param event - the event
/// @param name - the hook's name
/// @param stderr - the hook's stderr
fn blocked(event: HookEvent, name: &str, stderr: &str) -> HookAnswer {
    let reason = stderr.trim();
    let reason = if reason.is_empty() { format!("The hook \"{name}\" exited with code 2 and gave no reason.") } else { reason.to_string() };
    HookAnswer { decision: Some(block_decision(event)), reason: Some(reason), ..Default::default() }
}

/// The decision a block means for an event: deny for a tool call, block for everything else.
/// @param event - the event
fn block_decision(event: HookEvent) -> HookDecision {
    if event == HookEvent::PreToolUse { HookDecision::Deny } else { HookDecision::Block }
}

/// Reads stdout after exit code 0. One JSON object is the answer; text with a JSON object on its
/// last line uses that line with a warning; anything else is plain text.
/// @param event - the event
/// @param stdout - the hook's stdout
pub fn read_stdout(event: HookEvent, stdout: &str) -> HookAnswer {
    let trimmed = stdout.trim();
    if trimmed.is_empty() {
        return HookAnswer::default();
    }
    if let Some(object) = json_object(trimmed) {
        return read_json(event, &object);
    }
    let last = trimmed.lines().last().unwrap_or("").trim();
    if let Some(object) = json_object(last) {
        let mut answer = read_json(event, &object);
        answer.warnings.push("text came before the JSON answer on stdout; the last line was used".into());
        return answer;
    }
    if trimmed.starts_with('{') {
        return HookAnswer { plain_text: Some(trimmed.to_string()), warnings: vec!["stdout starts with { but is not valid JSON, so it was read as plain text".into()], ..Default::default() };
    }
    HookAnswer { plain_text: Some(trimmed.to_string()), ..Default::default() }
}

/// Parses text as one JSON object.
/// @param text - the text
fn json_object(text: &str) -> Option<Map<String, Value>> {
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Object(map)) => Some(map),
        _ => None,
    }
}

/// Reads a JSON answer in Umbra's flat form, with Claude Code's form accepted as well.
/// @param event - the event
/// @param object - the parsed answer
pub fn read_json(event: HookEvent, object: &Map<String, Value>) -> HookAnswer {
    let mut answer = HookAnswer::default();
    for (key, value) in object {
        read_field(event, key, value, &mut answer);
    }
    answer
}

/// Reads one top level field of a JSON answer into `answer`.
/// @param event - the event
/// @param key - the field name
/// @param value - its value
/// @param answer - the answer so far
fn read_field(event: HookEvent, key: &str, value: &Value, answer: &mut HookAnswer) {
    match key {
        "decision" | "permissionDecision" => set_decision(event, key, value, answer),
        "reason" | "stopReason" | "permissionDecisionReason" => set_text(key, value, &mut answer.reason, &mut answer.warnings),
        "context" | "additionalContext" => set_text(key, value, &mut answer.context, &mut answer.warnings),
        "message" | "systemMessage" => set_text(key, value, &mut answer.message, &mut answer.warnings),
        "updated_output" | "updatedOutput" => set_text(key, value, &mut answer.updated_output, &mut answer.warnings),
        "updated_input" | "updatedInput" => set_object(key, value, &mut answer.updated_input, &mut answer.warnings),
        "end_session" => set_bool(key, value, &mut answer.end_session, &mut answer.warnings),
        "continue" => match value.as_bool() {
            Some(go_on) => answer.end_session |= !go_on,
            None => answer.warnings.push(wrong_type(key, "true or false")),
        },
        "env" => read_env(value, answer),
        "hookSpecificOutput" => read_specific(event, value, answer),
        "exit_code" | "suppressOutput" | "hookEventName" => {}
        other => answer.warnings.push(format!("the answer has a field Umbra does not know, `{other}`, which was ignored")),
    }
}

/// Reads Claude Code's `hookSpecificOutput` object.
/// @param event - the event
/// @param value - the object
/// @param answer - the answer so far
fn read_specific(event: HookEvent, value: &Value, answer: &mut HookAnswer) {
    let Some(object) = value.as_object() else {
        answer.warnings.push(wrong_type("hookSpecificOutput", "an object"));
        return;
    };
    for (key, inner) in object {
        read_field(event, key, inner, answer);
    }
}

/// Reads the `decision` field, checking it is one the event accepts.
/// @param event - the event
/// @param key - the field name, for messages
/// @param value - the field's value
/// @param answer - the answer so far
fn set_decision(event: HookEvent, key: &str, value: &Value, answer: &mut HookAnswer) {
    let Some(word) = value.as_str() else {
        answer.warnings.push(wrong_type(key, "a string"));
        return;
    };
    let decision = match (event, word.to_lowercase().as_str()) {
        (HookEvent::PreToolUse, "allow" | "approve") => HookDecision::Allow,
        (HookEvent::PreToolUse, "deny" | "block") => HookDecision::Deny,
        (HookEvent::PreToolUse, "ask") => HookDecision::Ask,
        (HookEvent::Stop | HookEvent::UserPromptSubmit | HookEvent::PostToolUse | HookEvent::PreCompact, "block" | "deny") => HookDecision::Block,
        (_, "allow" | "approve" | "continue") => return,
        _ => {
            answer.warnings.push(format!("`{key}` is \"{word}\", which the {} event does not accept; it was ignored", event.key()));
            return;
        }
    };
    answer.decision = Some(decision);
}

/// Reads a text field.
/// @param key - the field name
/// @param value - its value
/// @param slot - where the text goes
/// @param warnings - where a wrong type is reported
fn set_text(key: &str, value: &Value, slot: &mut Option<String>, warnings: &mut Vec<String>) {
    match value {
        Value::String(text) => *slot = Some(text.clone()),
        Value::Null => {}
        _ => warnings.push(wrong_type(key, "a string")),
    }
}

/// Reads an object field.
/// @param key - the field name
/// @param value - its value
/// @param slot - where the object goes
/// @param warnings - where a wrong type is reported
fn set_object(key: &str, value: &Value, slot: &mut Option<Value>, warnings: &mut Vec<String>) {
    match value {
        Value::Object(_) => *slot = Some(value.clone()),
        Value::Null => {}
        _ => warnings.push(wrong_type(key, "an object")),
    }
}

/// Reads a true or false field.
/// @param key - the field name
/// @param value - its value
/// @param slot - where it goes
/// @param warnings - where a wrong type is reported
fn set_bool(key: &str, value: &Value, slot: &mut bool, warnings: &mut Vec<String>) {
    match value.as_bool() {
        Some(flag) => *slot = flag,
        None => warnings.push(wrong_type(key, "true or false")),
    }
}

/// Reads the `env` field: string values only.
/// @param value - the field's value
/// @param answer - the answer so far
fn read_env(value: &Value, answer: &mut HookAnswer) {
    let Some(object) = value.as_object() else {
        answer.warnings.push(wrong_type("env", "an object of strings"));
        return;
    };
    for (name, text) in object {
        match text.as_str() {
            Some(text) => {
                answer.env.insert(name.clone(), text.to_string());
            }
            None => answer.warnings.push(format!("env.{name} is not a string and was ignored")),
        }
    }
}

/// The warning for a field of the wrong type.
/// @param key - the field name
/// @param expected - what it should be
fn wrong_type(key: &str, expected: &str) -> String {
    format!("the answer's `{key}` should be {expected}; it was ignored")
}

/// The line of stderr that best says what went wrong: the first line that names an error, such
/// as Node's `Error: ENOENT ...` after its stack position, or else the first line that is not blank.
/// @param text - the text
fn first_line(text: &str) -> Option<String> {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|line| !line.is_empty()).collect();
    let named = lines.iter().find(|line| line.contains("Error") || line.contains("error:") || line.starts_with("Traceback"));
    named.or(lines.first()).map(|line| line.chars().take(200).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a finished process outcome.
    /// @param code - the exit code
    /// @param stdout - what it printed
    /// @param stderr - what it printed on stderr
    fn raw(code: i32, stdout: &str, stderr: &str) -> RawOutcome {
        RawOutcome { exit_code: Some(code), stdout: stdout.into(), stderr: stderr.into(), failure: None }
    }

    #[test]
    fn exit_codes_have_claude_codes_meanings() {
        let denied = read_answer(HookEvent::PreToolUse, "h", &raw(2, "", "no pushing"), OnError::Warn);
        assert_eq!((denied.decision, denied.reason.as_deref()), (Some(HookDecision::Deny), Some("no pushing")));
        let stop = read_answer(HookEvent::Stop, "h", &raw(2, "", "tests fail"), OnError::Warn);
        assert_eq!(stop.decision, Some(HookDecision::Block));
        let error = read_answer(HookEvent::PreToolUse, "h", &raw(1, "", "boom"), OnError::Warn);
        assert_eq!((error.decision, error.error.as_deref()), (None, Some("exited with code 1: boom")));
        let strict = read_answer(HookEvent::PreToolUse, "h", &raw(1, "", ""), OnError::Block);
        assert_eq!(strict.decision, Some(HookDecision::Deny));
    }

    #[test]
    fn both_answer_forms_are_read_and_unknown_fields_are_reported() {
        let flat = read_answer(HookEvent::PreToolUse, "h", &raw(0, r#"{"decision":"deny","reason":"r","bogus":1}"#, ""), OnError::Warn);
        assert_eq!(flat.decision, Some(HookDecision::Deny));
        assert!(flat.warnings[0].contains("`bogus`"));
        let claude = r#"{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"why","additionalContext":"ctx"}}"#;
        let answer = read_answer(HookEvent::PreToolUse, "h", &raw(0, claude, ""), OnError::Warn);
        assert_eq!((answer.decision, answer.reason.as_deref(), answer.context.as_deref()), (Some(HookDecision::Deny), Some("why"), Some("ctx")));
        assert!(answer.warnings.is_empty(), "{:?}", answer.warnings);
    }

    #[test]
    fn text_before_the_json_answer_is_a_warning_and_the_last_line_is_used() {
        let answer = read_answer(HookEvent::Stop, "h", &raw(0, "profile says hi\n{\"decision\":\"block\",\"reason\":\"no\"}", ""), OnError::Warn);
        assert_eq!(answer.decision, Some(HookDecision::Block));
        assert_eq!(answer.warnings.len(), 1);
        let plain = read_answer(HookEvent::SessionStart, "h", &raw(0, "just text", ""), OnError::Warn);
        assert_eq!(plain.plain_text.as_deref(), Some("just text"));
    }
}
