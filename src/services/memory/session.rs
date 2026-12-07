//! Memory for one running session: the open store, the project, and the steps the agent loop
//! calls. Every step returns quietly when it fails, because memory never stops a session.

use std::path::Path;
use std::time::Instant;

use serde_json::{Value, json};

use super::block_service::{BlockInput, HINT_LINE, render_block};
use super::index_service::{index_journal, index_pending};
use super::note_service::{NewNote, Origin};
use super::recall_service::{SearchFeatures, recall};
use crate::models::memory::{MemoryConfig, Note, RecallItem, RecallLimits, RecallScope, StoredSession};
use crate::models::message::Message;
use crate::repositories::memory_repository::MemoryStore;
use crate::services::providers::ToolSpec;

/// What the session's memory did, for the trajectory and the eval.
#[derive(Debug, Default, Clone)]
pub struct MemoryStats {
    pub blocks: u32,
    pub items: u32,
    pub block_tokens: u64,
    pub recall_ms: Vec<u64>,
    pub slow: u32,
    pub tool_recalls: u32,
    pub tool_remembers: u32,
    pub indexed_windows: usize,
    pub start_index_ms: u64,
}

/// Memory for one session.
pub struct MemorySession {
    pub config: MemoryConfig,
    store: MemoryStore,
    features: SearchFeatures,
    project: String,
    session_id: String,
    /// The sessions this one was forked from. Their windows and notes are left out, because what
    /// they hold after the fork point is not part of this session.
    parent_sessions: Vec<String>,
    blocks_sent: u32,
    pub stats: MemoryStats,
}

impl MemorySession {
    /// Opens the store for a session, or prints one warning line and returns None when it
    /// cannot be opened, so the session runs with memory off.
    /// @param config - the memory settings
    /// @param cwd - the working folder
    /// @param session_id - the session id
    pub fn open(config: &MemoryConfig, cwd: &Path, session_id: &str) -> Option<MemorySession> {
        if !config.enabled {
            return None;
        }
        match super::open_store(config) {
            Ok(store) => {
                let vectors = config.vectors != "off" && store.has_vector_column();
                let features = SearchFeatures { vectors, rerank: config.rerank != "off" && vectors };
                Some(MemorySession { config: config.clone(), store, features, project: super::project_of(cwd), session_id: session_id.to_string(), parent_sessions: Vec::new(), blocks_sent: 0, stats: MemoryStats::default() })
            }
            Err(error) => {
                eprintln!("umbra: memory is off for this session: {error:#}");
                None
            }
        }
    }

    /// Sets the session id, which a front end may assign after the store was opened.
    /// @param id - the session id
    pub fn set_session_id(&mut self, id: &str) {
        self.session_id = id.to_string();
    }

    /// Adds sessions this one was forked from, whose windows and notes every search leaves out.
    /// @param ids - the session ids; empty ids are ignored
    pub fn add_parent_sessions(&mut self, ids: &[String]) {
        for id in ids.iter().filter(|id| !id.is_empty()) {
            if !self.parent_sessions.contains(id) {
                self.parent_sessions.push(id.clone());
            }
        }
    }

    /// Indexes the saved sessions that ended without being indexed. Runs once, before the first
    /// block of a session.
    fn index_waiting_sessions(&mut self) {
        if !self.config.index_on_start {
            return;
        }
        let started = Instant::now();
        match index_pending(&self.store, &self.config, self.features.vectors, &self.session_id) {
            Ok(outcome) => {
                self.stats.indexed_windows += outcome.windows;
                let _ = self.store.compact_when_due(outcome.windows as u64, u64::MAX);
            }
            Err(_) => self.features.vectors = false,
        }
        self.stats.start_index_ms = started.elapsed().as_millis() as u64;
    }

    /// The memory block for a user message, or None when memory has nothing to add. The first
    /// call of a session also indexes waiting sessions and adds the pinned notes. Items whose text
    /// is still in the conversation are left out.
    /// @param typed - the person's words
    /// @param in_context - true for a text the conversation already holds
    pub fn block_for(&mut self, typed: &str, in_context: &dyn Fn(&str) -> bool) -> Option<String> {
        let first = self.blocks_sent == 0;
        self.blocks_sent += 1;
        if self.config.inject == "off" || (self.config.inject == "session_start" && !first) {
            return (first && self.config.hint && self.config.recall_tool).then(|| HINT_LINE.to_string());
        }
        if first {
            self.index_waiting_sessions();
        }
        let pinned = if first { self.pinned_notes(typed) } else { Vec::new() };
        let budget = search_budget(&self.config, &pinned);
        let shown = super::block_service::pinned_shown(&self.config, &pinned, &self.project);
        let pinned_rows: Vec<i64> = pinned.iter().take(shown).map(|n| n.chunk_id).collect();
        let mut items = self.search(typed, false, self.config.max_items, budget, pinned_rows);
        items.retain(|item| !in_context(&item_sample(&item.body)));
        let block = render_block(&self.config, &BlockInput { items: &items, pinned: first.then_some(pinned.as_slice()), project: &self.project });
        if let Some(text) = &block {
            self.stats.blocks += 1;
            self.stats.items += items.len() as u32;
            self.stats.block_tokens += crate::utils::tokens::estimate_text_tokens(text);
            self.record_use(&items, "inject");
        }
        block.or_else(|| (first && self.config.hint && self.config.recall_tool).then(|| HINT_LINE.to_string()))
    }

    /// Leaves out the windows of the sessions this one was forked from, and the notes written from
    /// them.
    /// @param items - the hits, changed in place
    fn drop_parent_items(&self, items: &mut Vec<RecallItem>) {
        if self.parent_sessions.is_empty() {
            return;
        }
        let rows: Vec<i64> = items.iter().filter(|i| i.role == "note").map(|i| i.id).collect();
        let sources = self.store.note_sources(&rows).unwrap_or_default();
        items.retain(|i| {
            let session = if i.role == "note" { sources.get(&i.id).map(String::as_str).unwrap_or("") } else { i.session_id.as_str() };
            !self.parent_sessions.iter().any(|p| p == session)
        });
    }

    /// Runs one search and times it.
    /// @param query - the words
    /// @param all_projects - read every project
    /// @param max_items - the most items
    /// @param budget - the most tokens the items may use
    /// @param pinned_rows - search rows of the pinned notes, which the note places skip
    fn search(&mut self, query: &str, all_projects: bool, max_items: usize, budget: usize, pinned_rows: Vec<i64>) -> Vec<RecallItem> {
        let started = Instant::now();
        let scope = RecallScope { project: self.project.clone(), all_projects };
        let limits = RecallLimits { max_items, budget_tokens: budget, min_confidence: self.config.min_confidence, pinned_rows };
        let mut items = recall(&self.store, &self.config, self.features, query, &scope, &limits).unwrap_or_default();
        self.drop_parent_items(&mut items);
        let ms = started.elapsed().as_millis() as u64;
        self.stats.recall_ms.push(ms);
        if ms > self.config.recall_timeout_ms {
            self.stats.slow += 1;
            let _ = self.store.bump_stat("slow_recalls", 1);
        }
        items
    }

    /// The active preference and convention notes of the global scope and this project, newest
    /// first.
    /// @param message - the message, which orders project candidates with `pinned_order = "tiers"`
    fn pinned_notes(&self, message: &str) -> Vec<crate::models::memory::Note> {
        if self.config.records == "raw_only" {
            return Vec::new();
        }
        let projects = vec![self.project.clone()];
        let statuses: &[&str] = if self.config.pin_candidates { &["active", "candidate"] } else { &["active"] };
        let notes = self.store.notes(statuses, &projects).unwrap_or_default();
        let filter = self.config.injection_filter;
        let mut notes: Vec<Note> = notes.into_iter().filter(|n| !self.parent_sessions.contains(&n.source_session)).filter(|n| n.kind == "preference" || n.kind == "convention").filter(|n| !(filter && n.origin == "extractor" && super::recall_service::looks_like_injection(&n.body))).collect();
        if self.config.pinned_order == "tiers" && self.config.pinned_rank == "local" && self.config.pinned_keywords {
            let _ = self.store.fill_keywords(&mut notes);
            if self.config.pinned_session_words {
                add_session_words(&self.store, &mut notes);
            }
        }
        if self.config.pinned_order == "tiers" { self.pinned_in_tiers(notes, message) } else { notes }
    }

    /// Orders pinnable notes in tiers: active notes, then global candidates up to
    /// `global_pin_chars`, then project candidates. Global and project candidates are each in the
    /// order a notes search for the message ranks them, with the ones it does not find after,
    /// newest first.
    /// @param notes - the pinnable notes, newest first
    /// @param message - the message
    fn pinned_in_tiers(&self, notes: Vec<Note>, message: &str) -> Vec<Note> {
        let (active, candidates): (Vec<Note>, Vec<Note>) = notes.into_iter().partition(|n| n.status == "active");
        let (mut global, mut project): (Vec<Note>, Vec<Note>) = candidates.into_iter().partition(|n| n.scope == "global");
        if self.config.pinned_ties == "oldest" {
            global.reverse();
            project.reverse();
        }
        let words = super::recall_service::keyword_query(message);
        let words = if self.config.note_query_stopwords { super::recall_service::without_stopwords(&words) } else { words };
        let projects = vec![self.project.clone(), "global".to_string()];
        let spec = crate::repositories::memory_repository::SearchSpec { words: &words, vector_text: None, question: None, projects: &projects, roles: &["note"], k: 300 };
        let rank: std::collections::HashMap<i64, usize> = if self.config.pinned_rank == "local" { local_rank(&global, &project, &words, &RankOptions { min_terms: self.config.pinned_min_terms, clean: self.config.pinned_terms_clean }) } else { self.store.search(&spec).unwrap_or_default().iter().enumerate().map(|(i, h)| (h.id, i)).collect() };
        let by_rank = |n: &Note| rank.get(&n.chunk_id).copied().unwrap_or(usize::MAX);
        global.sort_by_key(by_rank);
        let mut used = 0;
        let global: Vec<Note> = global.into_iter().take_while(|n| { used += n.body.len() + 40; used <= self.config.global_pin_chars }).collect();
        project.sort_by_key(by_rank);
        active.into_iter().chain(global).chain(project).collect()
    }

    /// Records which items were put into a request.
    /// @param items - the items
    /// @param path - `inject` or `recall_tool`
    fn record_use(&self, items: &[RecallItem], path: &str) {
        let (notes, chunks): (Vec<&RecallItem>, Vec<&RecallItem>) = items.iter().partition(|i| i.role == "note");
        let day = super::today();
        let _ = self.store.record_use("note", &notes.iter().map(|i| i.id).collect::<Vec<_>>(), &self.session_id, &day, path);
        let _ = self.store.record_use("chunk", &chunks.iter().map(|i| i.id).collect::<Vec<_>>(), &self.session_id, &day, path);
    }

    /// Answers a `recall` tool call with the items found, as text.
    /// @param arguments - `{ "query": ..., "all_projects": ... }`
    pub fn recall_tool(&mut self, arguments: &Value) -> String {
        let query = arguments.get("query").and_then(Value::as_str).unwrap_or("").trim().to_string();
        if query.is_empty() {
            return "recall needs a query: the words to search earlier sessions for.".into();
        }
        let all = arguments.get("all_projects").and_then(Value::as_bool).unwrap_or(false);
        self.stats.tool_recalls += 1;
        let items = self.search(&query, all, 8, self.config.inject_budget_tokens, Vec::new());
        self.record_use(&items, "recall_tool");
        render_block(&self.config, &BlockInput { items: &items, pinned: None, project: &self.project }).unwrap_or_else(|| "No earlier session matched.".into())
    }

    /// Answers a `remember` tool call by writing a note, and says the note's id.
    /// @param arguments - `{ "text": ..., "kind": ..., "scope": ... }`
    pub fn remember_tool(&mut self, arguments: &Value) -> String {
        let text = arguments.get("text").and_then(Value::as_str).unwrap_or("");
        let kind = arguments.get("kind").and_then(Value::as_str).unwrap_or("project_fact");
        let scope = arguments.get("scope").and_then(Value::as_str).unwrap_or("project");
        self.stats.tool_remembers += 1;
        match self.remember(text, kind, scope, Origin::ModelTool) {
            Ok(id) => format!("Saved note {id}."),
            Err(error) => format!("Nothing was saved: {error:#}"),
        }
    }

    /// Writes a note for this project.
    /// @param text - the note
    /// @param kind - its kind
    /// @param scope - `project` or `global`
    /// @param origin - who wrote it
    pub fn remember(&self, text: &str, kind: &str, scope: &str, origin: Origin) -> anyhow::Result<i64> {
        super::note_service::remember(&self.store, &NewNote { text, kind, scope, project: &self.project, session: &self.session_id, origin, keywords: "" }, self.features.vectors)
    }

    /// Forgets a fact or a note, and says what went.
    /// @param what - a note id or the words to forget
    pub fn forget(&self, what: &str) -> String {
        let dirs = super::saved_session_dirs();
        match super::note_service::forget(&self.store, what, &[], &super::note_service::SavedSessions { dirs: &dirs, skip: &self.session_id }) {
            Ok(done) => format!("Forgot {} note(s) and {} window(s) of history.{}", done.notes.len(), done.windows, super::files_note(done.files)),
            Err(error) => format!("Nothing was forgotten: {error:#}"),
        }
    }

    /// Indexes a session's journal from where the store left off: this session's at its end and
    /// before a compaction, and the saved part of a resumed session when it starts. Under
    /// `UMBRA_MEMORY_NOW` the session is filed under that clock's day.
    /// @param id - the session id
    /// @param journal - the journal file
    /// @param title - the session's title
    /// @param started_at - when it started, in Unix seconds
    pub fn index_session(&mut self, id: &str, journal: &Path, title: &str, started_at: f64) {
        if !journal.exists() {
            return;
        }
        let started_at = if std::env::var("UMBRA_MEMORY_NOW").is_ok() { super::now_seconds() } else { started_at };
        let session = StoredSession { id: id.to_string(), project: self.project.clone(), started_at: crate::utils::dates::day_string(if started_at > 0.0 { started_at } else { super::now_seconds() }), title: title.to_string(), indexed_through: 0 };
        if let Ok(count) = index_journal(&self.store, &self.config, self.features.vectors, &session, journal) {
            self.stats.indexed_windows += count;
            let _ = self.store.compact_when_due(count as u64, COMPACT_EVERY_WINDOWS);
        }
    }

    /// Runs the extract pass when `extract = "on_close"`. A pass whose model call failed leaves the
    /// session waiting. After a pass that worked, it also runs the pass for up to
    /// `CATCH_UP_PER_CLOSE` earlier sessions that are still waiting, such as one whose process
    /// ended before its own pass finished.
    /// @param provider - the model
    /// @param messages - the session's messages
    pub fn extract(&self, provider: &mut dyn crate::services::providers::Provider, messages: &[Message]) {
        if self.config.extract != "on_close" {
            return;
        }
        let ctx = super::extract_service::ExtractContext { store: &self.store, vectors: self.features.vectors, project: &self.project, session_id: &self.session_id, rule_check: self.config.rule_check };
        let Ok(outcome) = super::extract_service::extract(provider, &ctx, messages) else { return };
        if outcome.call_failed {
            return;
        }
        let _ = self.store.mark_extracted(&self.session_id, &super::today());
        let _ = super::extract_service::extract_pending(provider, &self.store, self.features.vectors, &self.session_id, self.config.rule_check, CATCH_UP_PER_CLOSE);
    }

    /// The memory stats as JSON, for the trajectory's info block.
    pub fn stats_json(&self) -> Value {
        json!({ "blocks": self.stats.blocks, "items": self.stats.items, "block_tokens": self.stats.block_tokens, "recall_ms": self.stats.recall_ms, "slow": self.stats.slow, "tool_recalls": self.stats.tool_recalls, "tool_remembers": self.stats.tool_remembers, "indexed_windows": self.stats.indexed_windows, "start_index_ms": self.stats.start_index_ms, "vectors": self.features.vectors, "rerank": self.features.rerank })
    }
}

/// The start of an item's text without its role, which the conversation holds word for word when
/// the item came from it.
/// @param body - the item's text
fn item_sample(body: &str) -> String {
    let text = body.split_once(": ").map(|(_, rest)| rest).unwrap_or(body);
    text.chars().take(120).collect()
}

/// The `recall` and `remember` tool definitions, by the settings.
/// @param config - the memory settings
pub fn memory_tool_specs(config: &MemoryConfig) -> Vec<ToolSpec> {
    let mut specs = Vec::new();
    if config.recall_tool {
        specs.push(ToolSpec { name: "recall".into(), description: "Search the records of earlier sessions with this user: what was said, decided and done. Use it when the task depends on something from an earlier session that the memory block in the message did not answer. Returns dated excerpts.".into(), input_schema: json!({ "type": "object", "properties": { "query": { "type": "string", "description": "The words to search for." }, "all_projects": { "type": "boolean", "description": "Also search other projects' sessions." } }, "required": ["query"] }) });
    }
    if config.remember_tool {
        specs.push(ToolSpec { name: "remember".into(), description: "Save a short note for later sessions: a preference or rule the user stated, a fact the code does not show, a decision, or a lesson learned. One or two sentences with absolute dates. The result gives the note's id.".into(), input_schema: json!({ "type": "object", "properties": { "text": { "type": "string" }, "kind": { "type": "string", "enum": crate::models::memory::NOTE_KINDS }, "scope": { "type": "string", "enum": ["project", "global"] } }, "required": ["text", "kind"] }) });
    }
    specs
}

/// Ranks candidate notes by BM25 computed over the candidates alone: a query word's rarity is
/// counted among these notes, so a word every task note repeats counts for little and a word only
/// one note holds counts for much. Notes no query word matches are left out of the ranking.
/// @param global - the global candidates
/// @param project - the project candidates
/// @param words - the keyword query
/// @param options - the fewest different query words a ranked note holds, and whether the terms are cleaned
fn local_rank(global: &[Note], project: &[Note], words: &str, options: &RankOptions) -> std::collections::HashMap<i64, usize> {
    let notes: Vec<&Note> = global.iter().chain(project.iter()).collect();
    let tokens: Vec<Vec<String>> = notes.iter().map(|n| rank_terms(&format!("{} {}", n.body, n.keywords), options.clean)).collect();
    let count = tokens.len().max(1) as f64;
    let average = tokens.iter().map(Vec::len).sum::<usize>() as f64 / count;
    let query_terms = rank_terms(words, options.clean);
    let query: std::collections::HashSet<&str> = query_terms.iter().map(String::as_str).filter(|w| w.len() > 1).collect();
    let mut scored: Vec<(i64, f64)> = Vec::new();
    for (note, doc) in notes.iter().zip(&tokens) {
        let mut score = 0.0;
        let mut matched = 0;
        for term in &query {
            let tf = doc.iter().filter(|t| t.as_str() == *term).count() as f64;
            if tf == 0.0 {
                continue;
            }
            matched += 1;
            let df = tokens.iter().filter(|d| d.iter().any(|t| t.as_str() == *term)).count() as f64;
            let idf = ((count - df + 0.5) / (df + 0.5) + 1.0).ln();
            score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * doc.len() as f64 / average.max(1.0)));
        }
        if score > 0.0 && matched >= options.min_terms {
            scored.push((note.chunk_id, score));
        }
    }
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.into_iter().enumerate().map(|(i, (id, _))| (id, i)).collect()
}

/// Adds to each note's ranking words the title of the session the note came from, which is the
/// start of the first message the user typed there. The words only rank the note and are never shown.
/// @param store - the memory store
/// @param notes - the candidate notes, changed in place
fn add_session_words(store: &MemoryStore, notes: &mut [Note]) {
    let mut sessions: Vec<String> = notes.iter().map(|n| n.source_session.clone()).filter(|s| !s.is_empty()).collect();
    sessions.sort();
    sessions.dedup();
    let Ok(words) = store.session_titles(&sessions) else { return };
    for note in notes.iter_mut() {
        if let Some(said) = words.get(&note.source_session) {
            note.keywords = format!("{} {}", note.keywords, said);
        }
    }
}

/// How `local_rank` reads terms.
struct RankOptions {
    /// The fewest different query words a ranked note holds.
    min_terms: usize,
    /// Leave out function words and count a plural as its singular.
    clean: bool,
}

/// Words that say nothing about what a note or a request is about.
const FUNCTION_WORDS: &[&str] = &["a", "an", "the", "and", "or", "but", "if", "then", "so", "of", "to", "in", "on", "at", "by", "for", "with", "from", "into", "onto", "up", "out", "as", "is", "are", "was", "were", "be", "been", "being", "it", "its", "this", "that", "these", "those", "there", "here", "than", "not", "no", "do", "does", "did", "has", "have", "had", "can", "could", "should", "would", "will", "shall", "may", "might", "must", "i", "you", "he", "she", "we", "they", "me", "my", "our", "your", "their", "them", "us", "what", "which", "who", "when", "where", "how", "all", "any", "each", "every", "many", "much", "more", "most", "some", "such", "only", "also", "just", "very", "too", "e.g", "etc"];

/// The terms of a text for `local_rank`: its keyword query words, and with `clean` without
/// function words and with a plural counted as its singular.
/// @param text - the text
/// @param clean - leave out function words and fold plurals
pub(super) fn rank_terms(text: &str, clean: bool) -> Vec<String> {
    let words = super::recall_service::keyword_query(text);
    let words = words.split(' ').filter(|w| !w.is_empty()).map(str::to_string);
    if !clean {
        return words.collect();
    }
    words.filter(|w| !FUNCTION_WORDS.contains(&w.as_str())).map(|w| singular(&w)).collect()
}

/// A plain English plural as its singular: `files` as `file`, `entries` as `entry`. Words ending
/// in `ss`, `us` or `is` and words of three letters or fewer are left alone.
/// @param word - a lower case word
fn singular(word: &str) -> String {
    if word.len() <= 3 || word.ends_with("ss") || word.ends_with("us") || word.ends_with("is") || !word.ends_with('s') {
        return word.to_string();
    }
    if let Some(stem) = word.strip_suffix("ies") {
        return format!("{stem}y");
    }
    word[..word.len() - 1].to_string()
}

/// How many earlier sessions that are still waiting for their notes pass a session's close reads,
/// after its own pass. Each one is one more model call before the process ends, so the close of a
/// session stays short and a backlog is read a little at each close.
const CATCH_UP_PER_CLOSE: usize = 1;

/// Windows stored since the last merge of the search table that make a session's close merge it.
/// The first search of each process replays every window written since the last merge, and a
/// merge of 500 sessions takes about 5 seconds, so it runs at a close and not before a request.
const COMPACT_EVERY_WINDOWS: u64 = 500;

/// The tokens a block's search may use: the whole budget, or with `budget_covers_pinned` what
/// the pinned notes leave of it, and never less than 200.
/// @param config - the memory settings
/// @param pinned - the notes the block pins
fn search_budget(config: &MemoryConfig, pinned: &[Note]) -> usize {
    if !config.budget_covers_pinned {
        return config.inject_budget_tokens;
    }
    let chars = pinned.iter().map(|n| n.body.len() + 40).sum::<usize>().min(config.pinned_chars);
    config.inject_budget_tokens.saturating_sub(chars / 4).max(config.search_min_tokens)
}
