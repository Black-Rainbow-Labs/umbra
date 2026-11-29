//! The note service: short dated notes that `/remember`, the `remember` tool and the extract
//! service write, and `/forget` and `umbra memory forget` retire. A note is stored in the search
//! table too, so one search finds raw windows and notes together.

use anyhow::{Result, bail};
use sha2::{Digest, Sha256};

use crate::models::memory::{NOTE_KINDS, Note};
use crate::repositories::memory_repository::MemoryStore;

/// The kind of a note typed with `/remember`: a preference or convention when it reads as a rule
/// (always, never, prefer, use ... for), otherwise a project fact.
/// @param text - the note
pub fn note_kind_of(text: &str) -> String {
    let lower = text.to_lowercase();
    let rule = ["always", "never", "prefer", "do not", "don't", "must", "should", "we use", "use "].iter().any(|w| lower.contains(w));
    if rule { "convention".into() } else { "project_fact".into() }
}

/// Where a note came from, and so whether it starts active or as a candidate.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Origin {
    UserCommand,
    ModelTool,
    Extractor,
}

impl Origin {
    /// The name stored in the `origin` column.
    pub fn name(self) -> &'static str {
        match self {
            Origin::UserCommand => "user_command",
            Origin::ModelTool => "model_tool",
            Origin::Extractor => "extractor",
        }
    }
}

/// What a new note says and where it applies.
#[derive(Debug, Clone)]
pub struct NewNote<'a> {
    pub text: &'a str,
    pub kind: &'a str,
    /// `global` or `project`.
    pub scope: &'a str,
    pub project: &'a str,
    pub session: &'a str,
    pub origin: Origin,
}

/// The hash a note is stored under: its words in lower case with the punctuation removed, so
/// the same sentence typed twice is one note.
/// @param text - the note text
pub fn note_hash(text: &str) -> String {
    let normal: String = text.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    let words: Vec<&str> = normal.split_whitespace().collect();
    let digest = Sha256::digest(words.join(" ").as_bytes());
    digest.iter().take(12).map(|b| format!("{b:02x}")).collect()
}

/// Writes a note and returns its id. A note from the extract service starts as a candidate;
/// the others are active at once.
/// @param store - the memory store
/// @param note - the note
/// @param vectors - true to store a vector with it
pub fn remember(store: &MemoryStore, note: &NewNote, vectors: bool) -> Result<i64> {
    let text = super::secret_filter::redact(note.text.trim());
    if text.is_empty() {
        bail!("a note needs some text");
    }
    let kind = if NOTE_KINDS.contains(&note.kind) { note.kind } else { "project_fact" };
    let scope = if note.scope == "global" { "global" } else { "project" };
    let status = if note.origin == Origin::Extractor { "candidate" } else { "active" };
    let record = Note { scope: scope.into(), project: note.project.into(), kind: kind.into(), body: text.clone(), origin: note.origin.name().into(), source_session: note.session.into(), created_at: super::today(), status: status.into(), ..Note::default() };
    store.insert_note(&record, &note_hash(&text), &super::today(), vectors)
}

/// The words of a text that identify it: those with a digit, an underscore, a hyphen inside the
/// word, or a capital after the first letter, which is how the markers of the memory eval and
/// most real identifiers look. When there are none, every word of four letters or more.
/// @param text - the text
fn identifying_words(text: &str) -> Vec<String> {
    let words: Vec<String> = text.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '-')).map(|w| w.trim_matches('-')).filter(|w| !w.is_empty()).map(String::from).collect();
    let marked: Vec<String> = words.iter().filter(|w| w.chars().any(|c| c.is_ascii_digit()) || w.contains('_') || w.contains('-') || w.chars().skip(1).any(char::is_uppercase)).map(|w| w.to_lowercase()).collect();
    if !marked.is_empty() {
        return marked;
    }
    words.iter().filter(|w| w.chars().count() >= 4).map(|w| w.to_lowercase()).collect()
}

/// True when a stored text holds a forgotten fact: every identifying word of the forgotten text
/// appears in it.
/// @param body - the stored text
/// @param forgotten - the forgotten texts
pub fn is_forgotten(body: &str, forgotten: &[String]) -> bool {
    let lower = body.to_lowercase();
    forgotten.iter().any(|fact| {
        let words = identifying_words(fact);
        !words.is_empty() && words.iter().all(|w| lower.contains(w.as_str()))
    })
}

/// What a forget removed.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Forgotten {
    pub notes: Vec<String>,
    pub windows: usize,
}

/// Forgets a fact: a note id retires that note; text retires every note that holds it, deletes
/// every raw window that holds it, and records it so no later search or index pass shows it.
/// @param store - the memory store
/// @param what - a note id or the text to forget
/// @param projects - the projects whose windows are searched, or every project when empty
pub fn forget(store: &MemoryStore, what: &str, projects: &[String]) -> Result<Forgotten> {
    let what = what.trim();
    if what.is_empty() {
        bail!("say what to forget: a note id or some of its words");
    }
    if let Ok(id) = what.trim_start_matches('#').parse::<i64>() {
        let notes = store.notes(&["active", "candidate", "superseded"], &[])?;
        let Some(note) = notes.into_iter().find(|n| n.id == id) else { bail!("there is no note {id}") };
        store.set_note_status(id, "retired")?;
        store.add_forgotten(&note.body, &super::today())?;
        let windows = delete_matching_windows(store, &note.body, projects)?;
        return Ok(Forgotten { notes: vec![note.body], windows });
    }
    let facts = vec![what.to_string()];
    let mut out = Forgotten::default();
    for note in store.notes(&["active", "candidate", "superseded"], &[])? {
        if is_forgotten(&note.body, &facts) {
            store.set_note_status(note.id, "retired")?;
            out.notes.push(note.body);
        }
    }
    store.add_forgotten(what, &super::today())?;
    out.windows = delete_matching_windows(store, what, projects)?;
    Ok(out)
}

/// Deletes the raw windows that hold a forgotten fact and returns how many went.
/// @param store - the memory store
/// @param fact - the forgotten text
/// @param projects - the projects to search
fn delete_matching_windows(store: &MemoryStore, fact: &str, projects: &[String]) -> Result<usize> {
    let words = super::recall_service::keyword_query(&identifying_words(fact).join(" "));
    if words.is_empty() {
        return Ok(0);
    }
    let facts = vec![fact.to_string()];
    let mut removed = 0;
    for (id, body, role) in store.chunks_matching(&words, projects)? {
        if role != "note" && is_forgotten(&body, &facts) {
            store.delete_chunk(id)?;
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_sentence_typed_twice_has_one_hash() {
        assert_eq!(note_hash("Money is integer cents."), note_hash("money  is integer CENTS"));
        assert_ne!(note_hash("money is integer cents"), note_hash("money is float dollars"));
    }

    #[test]
    fn a_forgotten_fact_is_found_by_its_identifying_words() {
        let facts = vec!["The staging port is 8123".to_string()];
        assert!(is_forgotten("user: use port 8123 for the staging server", &facts));
        assert!(!is_forgotten("user: use port 9000", &facts));
        let marker = vec!["deploy code LIS-7Q".to_string()];
        assert!(is_forgotten("assistant: the code is lis-7q", &marker));
    }
}
