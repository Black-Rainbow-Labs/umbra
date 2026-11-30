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
    /// Words that find the note, from the notes pass, or empty.
    pub keywords: &'a str,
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
    let record = Note { scope: scope.into(), project: note.project.into(), kind: kind.into(), body: text.clone(), origin: note.origin.name().into(), source_session: note.session.into(), created_at: super::today(), status: status.into(), keywords: super::secret_filter::redact(note.keywords.trim()), ..Note::default() };
    store.insert_note(&record, &note_hash(&text), &super::today(), vectors)
}

/// Words a forget never keys on, because nearly every window holds them.
const FORGET_STOPWORDS: &[&str] = &["the", "and", "for", "that", "this", "with", "from", "into", "our", "are", "was", "were", "is", "of", "to", "in", "on", "at", "it", "be", "as", "by", "an", "or", "we", "you", "your", "my", "me", "use", "uses", "used"];

/// The tokens of a text: split on whitespace and punctuation, keeping `.`, `_`, `-`, `@` and `/`
/// inside a token so that `sorrel.juniper.example` and `LIS-7Q` stay whole, in lower case, with
/// stopwords and one or two letter words left out. Each token says whether it is shaped like an
/// identifier: it holds a digit, one of those inner characters, or a capital after its first letter.
/// @param text - the text
fn tokens(text: &str) -> Vec<(String, bool)> {
    let mut out: Vec<(String, bool)> = Vec::new();
    for raw in text.split(|c: char| !(c.is_alphanumeric() || matches!(c, '.' | '_' | '-' | '@' | '/'))) {
        let word = raw.trim_matches(|c: char| matches!(c, '.' | '_' | '-' | '@' | '/'));
        if word.chars().count() < 3 || FORGET_STOPWORDS.contains(&word.to_lowercase().as_str()) {
            continue;
        }
        let shaped = word.chars().any(|c| c.is_ascii_digit() || matches!(c, '.' | '_' | '-' | '@' | '/')) || word.chars().skip(1).any(char::is_uppercase);
        let lower = word.to_lowercase();
        if !out.iter().any(|(w, _)| *w == lower) {
            out.push((lower, shaped));
        }
    }
    out
}

/// The terms a forget keys on, written as the forgotten table stores them: `any:` followed by the
/// terms when the text has words that pick it out (identifiers, and words that at most five stored
/// windows hold), so every window holding one of them goes; otherwise `all:` and every word, so only
/// a window holding all of them goes.
/// @param store - the memory store
/// @param text - the text to forget
/// @param projects - the projects searched
fn forget_terms(store: &MemoryStore, text: &str, projects: &[String]) -> Result<String> {
    let words = tokens(text);
    let mut picked = Vec::new();
    for (word, shaped) in &words {
        if *shaped {
            picked.push(word.clone());
            continue;
        }
        let holders = store.chunks_matching(&super::recall_service::keyword_query(word), projects)?.into_iter().filter(|(_, body, _)| body.to_lowercase().contains(word.as_str())).count();
        if holders <= 5 {
            picked.push(word.clone());
        }
    }
    if picked.is_empty() {
        return Ok(format!("all:{}", words.iter().map(|(w, _)| w.as_str()).collect::<Vec<_>>().join("\n")));
    }
    Ok(format!("any:{}", picked.join("\n")))
}

/// True when a stored text holds a forgotten fact. An `any:` entry matches a text that holds any of
/// its terms, an `all:` entry one that holds all of them; an entry written before these prefixes is
/// read as `all:` over its tokens.
/// @param body - the stored text
/// @param forgotten - the forgotten table's entries
pub fn is_forgotten(body: &str, forgotten: &[String]) -> bool {
    let lower = body.to_lowercase();
    forgotten.iter().any(|entry| {
        if let Some(terms) = entry.strip_prefix("any:") {
            return terms.lines().any(|t| !t.is_empty() && lower.contains(t));
        }
        let terms: Vec<String> = match entry.strip_prefix("all:") {
            Some(terms) => terms.lines().map(String::from).collect(),
            None => tokens(entry).into_iter().map(|(w, _)| w).collect(),
        };
        !terms.is_empty() && terms.iter().all(|t| lower.contains(t.as_str()))
    })
}

/// What a forget removed.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Forgotten {
    pub notes: Vec<String>,
    pub windows: usize,
}

/// Forgets a fact: a note id retires that note; text retires every note that holds it. Either way
/// every raw window that holds the fact is deleted, and the fact's terms are recorded so no later
/// search or index pass shows it.
/// @param store - the memory store
/// @param what - a note id or the text to forget
/// @param projects - the projects whose windows are searched, or every project when empty
pub fn forget(store: &MemoryStore, what: &str, projects: &[String]) -> Result<Forgotten> {
    let what = what.trim();
    if what.is_empty() {
        bail!("say what to forget: a note id or some of its words");
    }
    let notes = store.notes(&["active", "candidate", "superseded"], &[])?;
    let (text, mut retired) = match what.trim_start_matches('#').parse::<i64>() {
        Ok(id) => {
            let Some(note) = notes.iter().find(|n| n.id == id) else { bail!("there is no note {id}") };
            store.set_note_status(id, "retired")?;
            (note.body.clone(), vec![note.body.clone()])
        }
        Err(_) => (what.to_string(), Vec::new()),
    };
    let entry = forget_terms(store, &text, projects)?;
    let entries = vec![entry.clone()];
    let matching: Vec<&Note> = notes.iter().filter(|n| !retired.contains(&n.body) && is_forgotten(&n.body, &entries)).collect();
    for note in matching {
        store.set_note_status(note.id, "retired")?;
        retired.push(note.body.clone());
    }
    store.add_forgotten(&entry, &super::today())?;
    let windows = delete_matching_windows(store, &entry, projects)?;
    Ok(Forgotten { notes: retired, windows })
}

/// Deletes the raw windows that a forgotten table entry matches and returns how many went.
/// @param store - the memory store
/// @param entry - the entry, `any:` or `all:` and its terms
/// @param projects - the projects to search
fn delete_matching_windows(store: &MemoryStore, entry: &str, projects: &[String]) -> Result<usize> {
    let terms: Vec<&str> = entry.split_once(':').map(|(_, t)| t).unwrap_or(entry).lines().filter(|t| !t.is_empty()).collect();
    let entries = vec![entry.to_string()];
    let mut removed = 0;
    let mut gone = std::collections::HashSet::new();
    for term in terms {
        let words = super::recall_service::keyword_query(term);
        if words.is_empty() {
            continue;
        }
        for (id, body, role) in store.chunks_matching(&words, projects)? {
            if role != "note" && !gone.contains(&id) && is_forgotten(&body, &entries) {
                store.delete_chunk(id)?;
                gone.insert(id);
                removed += 1;
            }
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
        assert!(is_forgotten("assistant: the code is lis-7q and the deploy", &marker));
        let any = vec!["any:sorrel.juniper.example".to_string()];
        assert!(is_forgotten("assistant: $ echo sorrel.juniper.example > first-MIRROR.txt", &any));
        assert_eq!(tokens("the mirror host is sorrel.juniper.example."), vec![("mirror".to_string(), false), ("host".to_string(), false), ("sorrel.juniper.example".to_string(), true)]);
    }
}
