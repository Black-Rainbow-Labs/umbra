//! The rule check: one short model call for each note the notes pass wrote as a preference or a
//! convention. Only those notes can be pinned at the start of a session, and the pinned part has
//! room for a few. The call keeps a note pinnable only when the person stated it as holding beyond
//! the task of that session, makes any other note a project fact (still found by a search, never
//! pinned), shortens a long rule to one sentence, and gives the rule keywords for the work it
//! applies to, so a request that does not name the rule's topic still finds it.

use anyhow::Result;

use crate::models::message::Message;
use crate::repositories::memory_repository::{MemoryStore, RuleCheckChange};
use crate::services::providers::Provider;

const RULE_CHECK_SYSTEM: &str = "You check one note a coding assistant keeps. The note will be shown at the start of every later session in the same project, so it must be a standing rule: something the person said holds beyond the one task of that session, such as a preference about how they like work done, or a rule for names, formats, style or structure in the repository or in all their work. A requirement, a fact or a detail of the task the person asked for in that session is not a standing rule, even when it is worded as one.

A later request that needs the rule will almost never name it. Before you answer, think of five different requests a person could make in which the rule must be followed but which do not mention it, and note the words those requests use.

Answer in this form:
verdict: rule or task
text: the rule in one sentence of at most 140 characters, keeping every name, value and example the note gives
keywords: 8 to 14 words from those imagined requests: the things a person asks to add, change or show when the rule applies, not the words of the rule itself

Example. Note: Every database table name in this project is a plural noun in snake_case, for example order_items.
verdict: rule
text: Every database table name is a plural noun in snake_case, for example order_items.
keywords: table, migration, schema, store, save, record, model, entity, create, persist, column, database

Example. Note: The release script must copy build/ to a folder named dist-old before it starts, because the deploy job reads it there.
verdict: task";

/// What the check answered for one note.
#[derive(Debug, Clone, PartialEq)]
pub struct RuleCheck {
    /// True when the note is a standing rule.
    pub rule: bool,
    /// The shortened rule, or empty to keep the note's text.
    pub text: String,
    pub keywords: String,
}

/// Reads the check's reply. Returns None when it has no verdict line.
/// @param reply - the model's reply
pub fn parse_rule_check(reply: &str) -> Option<RuleCheck> {
    let field = |name: &str| reply.lines().map(|l| l.trim().trim_start_matches(['*', '-', ' '])).find(|l| l.to_lowercase().starts_with(name)).map(|l| l[name.len()..].trim().trim_matches('*').trim().to_string()).unwrap_or_default();
    let verdict = field("verdict:").to_lowercase();
    if !verdict.starts_with("rule") && !verdict.starts_with("task") {
        return None;
    }
    Some(RuleCheck { rule: verdict.starts_with("rule"), text: field("text:"), keywords: field("keywords:") })
}

/// Asks the model about one note.
/// @param provider - the model
/// @param note - the note's text
/// @param said - what the person said in the session the note came from
pub fn check_note(provider: &mut dyn Provider, note: &str, said: &str) -> Option<RuleCheck> {
    let context = if said.trim().is_empty() { String::new() } else { format!("What the person said in that session:\n{said}\n\n") };
    let request = [Message::system(RULE_CHECK_SYSTEM), Message::user(format!("{context}Note: {note}"))];
    let reply = provider.complete(&request, &[]).ok()?.content;
    parse_rule_check(&reply)
}

/// The change a check makes to a note: a rule keeps its kind, takes the shortened text when the
/// check gave one that is not longer, and adds the new keywords to the old; a task requirement
/// becomes a project fact with its text and keywords as they were.
/// @param kind - the note's kind
/// @param body - the note's text
/// @param keywords - the note's keywords
/// @param check - the check's answer
pub fn change_for(kind: &str, body: &str, keywords: &str, check: &RuleCheck) -> RuleCheckChange {
    let shorter = !check.text.is_empty() && check.text.len() <= body.len() && check.rule;
    let body = if shorter { super::secret_filter::redact(&check.text) } else { body.to_string() };
    let keywords = if check.rule && !check.keywords.is_empty() { [keywords, &super::secret_filter::redact(&check.keywords)].iter().filter(|k| !k.is_empty()).copied().collect::<Vec<_>>().join(", ") } else { keywords.to_string() };
    RuleCheckChange { kind: if check.rule { kind.to_string() } else { "project_fact".into() }, hash: super::note_service::note_hash(&body), body, keywords, verdict: if check.rule { "rule".into() } else { "task".into() }, day: super::today() }
}

/// Checks the pinnable notes the check has not read yet, oldest first, up to `limit` of them, and
/// returns how many it checked and how many it kept as rules. A note whose call fails is left
/// for the next run.
/// @param provider - the model
/// @param store - the memory store
/// @param vectors - true to store vectors with the new search rows
/// @param limit - the most notes to check
pub fn check_pending(provider: &mut dyn Provider, store: &MemoryStore, vectors: bool, limit: usize) -> Result<(usize, usize)> {
    let (mut checked, mut rules) = (0, 0);
    for note in store.unchecked_pinnable()?.into_iter().take(limit) {
        let said = store.session_user_text(&note.source_session, 1500).unwrap_or_default();
        let Some(check) = check_note(provider, &note.body, &said) else { continue };
        store.apply_rule_check(&note, &change_for(&note.kind, &note.body, &note.keywords, &check), vectors)?;
        checked += 1;
        rules += usize::from(check.rule);
    }
    let _ = store.bump_stat("rule_checks", checked as i64);
    let _ = store.bump_stat("rule_check_tasks", (checked - rules) as i64);
    Ok((checked, rules))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rule_keeps_its_kind_and_gains_keywords_and_a_task_becomes_a_project_fact() {
        let check = parse_rule_check("verdict: rule\ntext: Constants start with DC_.\nkeywords: constant, limit, top of file").unwrap();
        let change = change_for("convention", "Every constant name in this repository starts with DC_.", "naming, prefix", &check);
        assert_eq!((change.kind.as_str(), change.body.as_str(), change.verdict.as_str()), ("convention", "Constants start with DC_.", "rule"));
        assert_eq!(change.keywords, "naming, prefix, constant, limit, top of file");
        let task = parse_rule_check("**Verdict:** task\n").unwrap();
        let change = change_for("convention", "The Makefile stays simple.", "make", &task);
        assert_eq!((change.kind.as_str(), change.body.as_str(), change.keywords.as_str()), ("project_fact", "The Makefile stays simple.", "make"));
        assert!(parse_rule_check("I am not sure.").is_none());
    }
}
