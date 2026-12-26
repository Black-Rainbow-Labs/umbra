//! The memory store: one Inillucent file that holds the raw windows of earlier sessions, the
//! notes, and what has been indexed. Every SQL statement memory runs is in this file.

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, anyhow};
use inillucent::{Database, OpenOptions, Value};
pub use inillucent::EncryptionKey;

use crate::models::memory::{Note, RecallItem, StoredSession, Window};

/// The tables, created when the file is new. `mem_chunk` holds the text and the vector of every
/// window and note; `chunk_meta` says where each window came from.
const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS session (id TEXT PRIMARY KEY, project TEXT NOT NULL, started_at TEXT NOT NULL, title TEXT, indexed_through INTEGER NOT NULL DEFAULT 0, journal TEXT);
CREATE TABLE IF NOT EXISTS chunk_meta (chunk_id INTEGER PRIMARY KEY, session_id TEXT NOT NULL, seq_from INTEGER NOT NULL, seq_to INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS note (id INTEGER PRIMARY KEY, scope TEXT NOT NULL, project TEXT, kind TEXT NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL, origin TEXT NOT NULL, source_session TEXT, source_seq INTEGER, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', superseded_by INTEGER, last_used_at TEXT, use_count INTEGER NOT NULL DEFAULT 0, chunk_id INTEGER);
CREATE TABLE IF NOT EXISTS note_use (item_kind TEXT, item_id INTEGER, session_id TEXT, used_at TEXT, path TEXT);
CREATE TABLE IF NOT EXISTS memory_stat (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS forgotten (id INTEGER PRIMARY KEY, body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS extracted_session (id TEXT PRIMARY KEY, extracted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS note_check (note_id INTEGER PRIMARY KEY, verdict TEXT NOT NULL, checked_at TEXT NOT NULL);
";

/// What the rule check writes back to one note.
#[derive(Debug, Clone, PartialEq)]
pub struct RuleCheckChange {
    /// `preference`, `convention`, or `project_fact` for a requirement of one task.
    pub kind: String,
    pub body: String,
    /// The hash of the normalized text.
    pub hash: String,
    pub keywords: String,
    /// `standing` for a rule the person stated beyond one task, or `task`. Stores checked by an
    /// earlier version hold `rule`, which the next check reads again.
    pub verdict: String,
    /// Today's date.
    pub day: String,
}

/// The options of the search table that Inillucent fixes when the table is created: how the
/// keyword and vector lists are combined, and how many rows the reranker scores. A store keeps the
/// options it was created with.
#[derive(Debug, Clone, PartialEq)]
pub struct TableOptions {
    /// `adaptive`, `rrf` or `weighted`.
    pub fusion: String,
    /// The vector list's weight for `weighted`.
    pub vector_weight: f64,
    /// How many rows the reranker scores, from 1 to 1,000.
    pub rerank_depth: usize,
    /// Give the table a 768 number vector column. Without one, every row would still carry a
    /// vector of zeros that the first search of each process loads.
    pub vectors: bool,
}

impl Default for TableOptions {
    /// Inillucent's defaults: adaptive fusion and a rerank depth of 60.
    fn default() -> Self {
        TableOptions { fusion: "adaptive".into(), vector_weight: 0.5, rerank_depth: 60, vectors: true }
    }
}

/// The statement that creates the search table with its options. Created separately because a
/// virtual table has no `IF NOT EXISTS` form in every release.
/// @param options - the fusion and rerank depth
fn search_table_sql(options: &TableOptions) -> String {
    let fusion = match options.fusion.as_str() {
        "rrf" => ", fusion = 'rrf'".to_string(),
        "weighted" => format!(", vector_weight = {}", options.vector_weight.clamp(0.0, 1.0)),
        _ => String::new(),
    };
    let dims = if options.vectors { ", dims = 768" } else { "" };
    format!("CREATE VIRTUAL TABLE mem_chunk USING inillucent_search(body, project FACET, role FACET, day FACET{dims}{fusion}, rerank_depth = {})", options.rerank_depth.clamp(1, 1000))
}

/// An open store.
pub struct MemoryStore {
    db: Database,
    path: PathBuf,
    /// The one session every statement runs in, so a `BEGIN` covers the statements after it and
    /// no statement opens an engine of its own.
    session: u64,
}

/// How one search runs.
#[derive(Debug, Clone)]
pub struct SearchSpec<'a> {
    pub words: &'a str,
    /// The query vector's text, when vectors are used.
    pub vector_text: Option<&'a str>,
    /// The reranker's question, when the reranker is used.
    pub question: Option<&'a str>,
    /// Only these projects' rows.
    pub projects: &'a [String],
    /// Only these roles, or every role when empty.
    pub roles: &'a [&'a str],
    pub k: usize,
}

impl MemoryStore {
    /// Opens the store file with the default search table options, creating it and its tables
    /// when they are missing.
    /// @param path - the store file
    #[cfg(test)]
    pub fn open(path: &Path) -> Result<MemoryStore> {
        MemoryStore::open_with(path, &TableOptions::default(), None)
    }

    /// Opens the store file, creating it with these search table options when it is new. With a
    /// key, a new store is created encrypted, and a file that is not encrypted or was encrypted for
    /// another key is refused and left as it is.
    /// @param path - the store file
    /// @param table - the search table's options, used only when the table is created
    /// @param key - the encryption key, or None for an unencrypted store
    pub fn open_with(path: &Path, table: &TableOptions, key: Option<EncryptionKey>) -> Result<MemoryStore> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).with_context(|| format!("creating {}", dir.display()))?;
        }
        let keyed = key.is_some();
        let options = OpenOptions { key, busy_timeout: Some(Duration::from_secs(20)), ..OpenOptions::default() };
        let db = Database::open_with(path, options).map_err(|e| anyhow!("opening the memory store {}: {e}", path.display()))?;
        if keyed && !db.is_encrypted() {
            return Err(anyhow!("the memory store {} is not encrypted although a key was given", path.display()));
        }
        let session = db.session().session();
        let store = MemoryStore { db, path: path.to_path_buf(), session };
        store.create_schema(table)?;
        Ok(store)
    }

    /// The store's connection.
    fn conn(&self) -> inillucent::Connection<'_> {
        self.db.session_as(self.session)
    }

    /// Runs work inside one write transaction, committing when it succeeds and rolling back
    /// when it fails. A second process waits for the first to commit.
    /// @param work - the statements
    fn in_write<T>(&self, work: impl FnOnce() -> Result<T>) -> Result<T> {
        self.conn().execute("BEGIN IMMEDIATE", &[]).map_err(|e| anyhow!("starting a memory write: {e}"))?;
        let outcome = work();
        let end = if outcome.is_ok() { "COMMIT" } else { "ROLLBACK" };
        self.conn().execute(end, &[]).map_err(|e| anyhow!("{e}"))?;
        outcome
    }

    /// The store file's path.
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Creates the tables that do not exist yet, in one write transaction. Two processes that
    /// open a new store at the same moment then take turns: without the transaction, Inillucent
    /// 2.10.2 left a table whose later columns no query could read when both ran
    /// `CREATE TABLE IF NOT EXISTS` at once.
    fn create_schema(&self, table: &TableOptions) -> Result<()> {
        let ready = self.rows("SELECT count(*) FROM sqlite_master WHERE name IN ('mem_chunk', 'forgotten', 'extracted_session', 'note_check')", &[])?;
        if ready.first().and_then(|r| r.first()) == Some(&Value::Integer(4)) {
            return Ok(());
        }
        self.in_write(|| {
            self.conn().execute_batch(SCHEMA).map_err(|e| anyhow!("creating the memory tables: {e}"))?;
            if self.rows("SELECT name FROM sqlite_master WHERE name = 'mem_chunk'", &[])?.is_empty() {
                self.exec(&search_table_sql(table), &[]).map_err(|e| anyhow!("creating the memory search table: {e}"))?;
            }
            Ok(())
        })
    }

    /// Runs a statement that changes rows and returns how many it changed.
    /// @param sql - the statement
    /// @param params - its parameters
    fn exec(&self, sql: &str, params: &[Value]) -> Result<u64> {
        self.conn().execute(sql, params).map_err(|e| anyhow!("{e}"))
    }

    /// Runs a query and returns every row.
    /// @param sql - the query
    /// @param params - its parameters
    fn rows(&self, sql: &str, params: &[Value]) -> Result<Vec<Vec<Value>>> {
        Ok(self.conn().query_all(sql, params).map_err(|e| anyhow!("{e}"))?.rows)
    }

    /// Returns what the store knows about one session, or None when it has not been indexed.
    /// @param id - the session id
    pub fn session(&self, id: &str) -> Result<Option<StoredSession>> {
        let rows = self.rows("SELECT id, project, started_at, title, indexed_through FROM session WHERE id = ?1", &[text(id)])?;
        Ok(rows.first().map(|r| StoredSession { id: s(r, 0), project: s(r, 1), started_at: s(r, 2), title: s(r, 3), indexed_through: i(r, 4) as u64 }))
    }

    /// Writes a session's row, keeping how far it was indexed when the row exists.
    /// @param session - the session
    /// @param journal - the journal file it is read from
    pub fn upsert_session(&self, session: &StoredSession, journal: &str) -> Result<()> {
        let changed = self.exec("UPDATE session SET project = ?2, title = ?3, journal = ?4 WHERE id = ?1", &[text(&session.id), text(&session.project), text(&session.title), text(journal)])?;
        if changed == 0 {
            self.exec("INSERT INTO session (id, project, started_at, title, indexed_through, journal) VALUES (?1, ?2, ?3, ?4, 0, ?5)", &[text(&session.id), text(&session.project), text(&session.started_at), text(&session.title), text(journal)])?;
        }
        Ok(())
    }

    /// Records how many journal lines of a session are indexed.
    /// @param id - the session id
    /// @param through - the journal line count
    pub fn set_indexed_through(&self, id: &str, through: u64) -> Result<()> {
        self.exec("UPDATE session SET indexed_through = ?2 WHERE id = ?1", &[text(id), Value::Integer(through as i64)]).map(|_| ())
    }

    /// The next free row id of the search table.
    fn next_chunk_id(&self) -> Result<i64> {
        let rows = self.rows("SELECT max(chunk_id) FROM chunk_meta", &[])?;
        let notes = self.rows("SELECT max(chunk_id) FROM note", &[])?;
        Ok(rows.first().map(|r| i(r, 0)).unwrap_or(0).max(notes.first().map(|r| i(r, 0)).unwrap_or(0)) + 1)
    }

    /// Writes one session's windows in one transaction and returns their row ids.
    /// @param session_id - the session
    /// @param project - the project facet
    /// @param day - the day facet, `YYYY-MM-DD`
    /// @param windows - the windows
    /// @param vectors - true to store a vector with each window
    pub fn insert_windows(&self, session_id: &str, project: &str, day: &str, windows: &[Window], vectors: bool) -> Result<Vec<i64>> {
        self.in_write(|| {
            let mut id = self.next_chunk_id()?;
            let mut ids = Vec::new();
            for window in windows {
                insert_chunk(&self.conn(), id, &window.body, if window.global { "global" } else { project }, &window.role, day, vectors)?;
                self.exec("INSERT INTO chunk_meta (chunk_id, session_id, seq_from, seq_to, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", &[Value::Integer(id), text(session_id), Value::Integer(window.seq_from as i64), Value::Integer(window.seq_to as i64), text(day)])?;
                ids.push(id);
                id += 1;
            }
            Ok(ids)
        })
    }

    /// Runs one search and returns the hits best first, with the session title and day of each.
    /// @param spec - the words, vector text, question, projects, roles and k
    pub fn search(&self, spec: &SearchSpec) -> Result<Vec<RecallItem>> {
        if spec.words.trim().is_empty() {
            return Ok(Vec::new());
        }
        let mut params = vec![text(spec.words)];
        let mut sql = String::from("SELECT rowid, body, role, project, day, confidence(mem_chunk), score(mem_chunk) FROM mem_chunk WHERE mem_chunk MATCH ?1");
        if let Some(vector) = spec.vector_text {
            params.push(text(vector));
            sql.push_str(&format!(" AND vector = embed('search_query: ' || ?{})", params.len()));
        }
        if let Some(question) = spec.question {
            params.push(text(question));
            sql.push_str(&format!(" AND question = ?{}", params.len()));
        }
        sql.push_str(&in_list("project", spec.projects.iter().map(String::as_str), &mut params));
        if !spec.roles.is_empty() {
            sql.push_str(&in_list("role", spec.roles.iter().copied(), &mut params));
        }
        sql.push_str(&format!(" AND k = {} ORDER BY rank", spec.k.max(1)));
        let rows = self.rows(&sql, &params)?;
        let reranked = spec.question.is_some();
        let mut items: Vec<RecallItem> = rows.iter().map(|r| RecallItem { id: i(r, 0), body: s(r, 1), role: s(r, 2), project: s(r, 3), day: s(r, 4), confidence: f(r, 5), score: f(r, 6), reranked, title: String::new(), session_id: String::new() }).collect();
        self.attach_sessions(&mut items)?;
        Ok(items)
    }

    /// Fills each item's session id and title from `chunk_meta` and `session`.
    /// @param items - the hits
    fn attach_sessions(&self, items: &mut [RecallItem]) -> Result<()> {
        for item in items.iter_mut() {
            let rows = self.rows("SELECT m.session_id, s.title FROM chunk_meta m JOIN session s ON s.id = m.session_id WHERE m.chunk_id = ?1", &[Value::Integer(item.id)])?;
            if let Some(row) = rows.first() {
                item.session_id = s(row, 0);
                item.title = s(row, 1);
            }
        }
        Ok(())
    }

    /// Returns the row ids of notes that are superseded or retired, which a search leaves out.
    pub fn hidden_note_chunks(&self) -> Result<Vec<i64>> {
        Ok(self.rows("SELECT chunk_id FROM note WHERE status IN ('superseded', 'retired') AND chunk_id IS NOT NULL", &[])?.iter().map(|r| i(r, 0)).collect())
    }

    /// Writes a note and its search row, or returns the existing note's id when one with the same
    /// text is already stored for that scope and project (a retired one is made active again).
    /// @param note - the note
    /// @param hash - the hash of its normalized text
    /// @param day - today's date
    /// @param vectors - true to store a vector with it
    pub fn insert_note(&self, note: &Note, hash: &str, day: &str, vectors: bool) -> Result<i64> {
        self.in_write(|| {
            let existing = self.rows("SELECT id FROM note WHERE scope = ?1 AND project = ?2 AND hash = ?3", &[text(&note.scope), text(&note.project), text(hash)])?;
            if let Some(row) = existing.first() {
                let id = i(row, 0);
                self.exec("UPDATE note SET status = ?2 WHERE id = ?1 AND status = 'retired'", &[Value::Integer(id), text(&note.status)])?;
                return Ok(id);
            }
            let chunk = self.next_chunk_id()?;
            let facet = if note.scope == "global" { "global" } else { note.project.as_str() };
            let searched = if note.keywords.trim().is_empty() { note.body.clone() } else { format!("{}{}{})", note.body, crate::models::memory::KEYWORDS_MARK, note.keywords.trim()) };
            insert_chunk(&self.conn(), chunk, &searched, facet, "note", day, vectors)?;
            self.exec("INSERT INTO note (scope, project, kind, body, hash, origin, source_session, created_at, status, chunk_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)", &[text(&note.scope), text(&note.project), text(&note.kind), text(&note.body), text(hash), text(&note.origin), text(&note.source_session), text(&note.created_at), text(&note.status), Value::Integer(chunk)])?;
            Ok(self.rows("SELECT id FROM note WHERE chunk_id = ?1", &[Value::Integer(chunk)])?.first().map(|r| i(r, 0)).unwrap_or(0))
        })
    }

    /// Lists notes, newest first by the day of the session each came from (a note typed with
    /// /remember, by its own day), then by id.
    /// @param statuses - the statuses to list
    /// @param projects - only notes whose project is one of these, or every note when empty
    pub fn notes(&self, statuses: &[&str], projects: &[String]) -> Result<Vec<Note>> {
        let mut params = Vec::new();
        let mut sql = String::from("SELECT n.id, n.scope, n.project, n.kind, n.body, n.origin, n.source_session, n.created_at, n.status, n.chunk_id, COALESCE(se.started_at, n.created_at) AS said FROM note n LEFT JOIN session se ON se.id = n.source_session WHERE 1 = 1");
        sql.push_str(&in_list("n.status", statuses.iter().copied(), &mut params));
        if !projects.is_empty() {
            let list = in_list("n.project", projects.iter().map(String::as_str), &mut params);
            sql.push_str(&format!(" AND (n.scope = 'global'{})", list.replacen(" AND", " OR", 1)));
        }
        sql.push_str(" ORDER BY said DESC, n.id DESC");
        Ok(self.rows(&sql, &params)?.iter().map(|r| Note { id: i(r, 0), scope: s(r, 1), project: s(r, 2), kind: s(r, 3), body: s(r, 4), origin: s(r, 5), source_session: s(r, 6), created_at: s(r, 7), status: s(r, 8), chunk_id: i(r, 9), keywords: String::new() }).collect())
    }

    /// Sets a note's status.
    /// @param id - the note id
    /// @param status - the new status
    pub fn set_note_status(&self, id: i64, status: &str) -> Result<bool> {
        Ok(self.exec("UPDATE note SET status = ?2 WHERE id = ?1", &[Value::Integer(id), text(status)])? > 0)
    }

    /// Marks an old note as replaced by a newer one.
    /// @param old - the old note
    /// @param new - the note that replaces it
    pub fn supersede_note(&self, old: i64, new: i64) -> Result<()> {
        self.exec("UPDATE note SET status = 'superseded', superseded_by = ?2 WHERE id = ?1", &[Value::Integer(old), Value::Integer(new)]).map(|_| ())
    }

    /// Records that items were put into a model request.
    /// @param kind - `chunk` or `note`
    /// @param ids - the row ids
    /// @param session_id - the session
    /// @param day - today
    /// @param path - `inject` or `recall_tool`
    pub fn record_use(&self, kind: &str, ids: &[i64], session_id: &str, day: &str, path: &str) -> Result<()> {
        for id in ids {
            if kind == "note" {
                self.exec("UPDATE note SET use_count = use_count + 1, last_used_at = ?2 WHERE chunk_id = ?1", &[Value::Integer(*id), text(day)])?;
            }
            self.exec("INSERT INTO note_use (item_kind, item_id, session_id, used_at, path) VALUES (?1, ?2, ?3, ?4, ?5)", &[text(kind), Value::Integer(*id), text(session_id), text(day), text(path)])?;
        }
        Ok(())
    }

    /// Deletes one session's windows and row, and returns how many windows went.
    /// @param id - the session id
    pub fn delete_session(&self, id: &str) -> Result<usize> {
        let chunks: Vec<i64> = self.rows("SELECT chunk_id FROM chunk_meta WHERE session_id = ?1", &[text(id)])?.iter().map(|r| i(r, 0)).collect();
        for chunk in &chunks {
            self.exec("DELETE FROM mem_chunk WHERE rowid = ?1", &[Value::Integer(*chunk)])?;
        }
        self.exec("DELETE FROM chunk_meta WHERE session_id = ?1", &[text(id)])?;
        self.exec("DELETE FROM session WHERE id = ?1", &[text(id)])?;
        Ok(chunks.len())
    }

    /// Deletes a note and its search row. Returns false when there is no such note. The words stay
    /// in the file's free space until `purge_deleted`.
    /// @param id - the note id
    pub fn delete_note(&self, id: i64) -> Result<bool> {
        let rows = self.rows("SELECT chunk_id FROM note WHERE id = ?1", &[Value::Integer(id)])?;
        let Some(row) = rows.first() else { return Ok(false) };
        let chunk = i(row, 0);
        self.in_write(|| {
            self.delete_chunk(chunk)?;
            self.exec("DELETE FROM note_check WHERE note_id = ?1", &[Value::Integer(id)])?;
            Ok(self.exec("DELETE FROM note WHERE id = ?1", &[Value::Integer(id)])? > 0)
        })
    }

    /// Removes the words of deleted rows from the files: merges the search table, whose older
    /// segments still hold them, and folds the write ahead log into the store.
    pub fn purge_deleted(&self) -> Result<()> {
        self.compact()?;
        self.db.checkpoint().map_err(|e| anyhow!("folding the memory store's log: {e}"))
    }

    /// Returns the notes whose only source is a session.
    /// @param session_id - the session
    pub fn notes_from_session(&self, session_id: &str) -> Result<Vec<i64>> {
        Ok(self.rows("SELECT id FROM note WHERE source_session = ?1", &[text(session_id)])?.iter().map(|r| i(r, 0)).collect())
    }

    /// Returns the row ids and text of every window, for `forget` to find a fact in raw history.
    /// @param words - the words to search for
    /// @param projects - the projects to search
    pub fn chunks_matching(&self, words: &str, projects: &[String]) -> Result<Vec<(i64, String, String)>> {
        let mut params = vec![text(words)];
        let mut sql = String::from("SELECT rowid, body, role FROM mem_chunk WHERE mem_chunk MATCH ?1");
        sql.push_str(&in_list("project", projects.iter().map(String::as_str), &mut params));
        sql.push_str(" AND k = 1000 ORDER BY rank");
        Ok(self.rows(&sql, &params)?.iter().map(|r| (i(r, 0), s(r, 1), s(r, 2))).collect())
    }

    /// Deletes one window.
    /// @param id - the row id
    pub fn delete_chunk(&self, id: i64) -> Result<()> {
        self.exec("DELETE FROM mem_chunk WHERE rowid = ?1", &[Value::Integer(id)])?;
        self.exec("DELETE FROM chunk_meta WHERE chunk_id = ?1", &[Value::Integer(id)]).map(|_| ())
    }

    /// Records a forgotten fact, so a search never shows it again and a later index pass does not
    /// store it again.
    /// @param body - the forgotten text
    /// @param day - today
    pub fn add_forgotten(&self, body: &str, day: &str) -> Result<()> {
        self.exec("INSERT INTO forgotten (body, created_at) VALUES (?1, ?2)", &[text(body), text(day)]).map(|_| ())
    }

    /// Returns every forgotten text.
    pub fn forgotten(&self) -> Result<Vec<String>> {
        Ok(self.rows("SELECT body FROM forgotten", &[])?.iter().map(|r| s(r, 0)).collect())
    }

    /// Records that a session's notes pass ran, so it is not run again.
    /// @param id - the session id
    /// @param day - today
    pub fn mark_extracted(&self, id: &str, day: &str) -> Result<()> {
        self.exec("DELETE FROM extracted_session WHERE id = ?1", &[text(id)])?;
        self.exec("INSERT INTO extracted_session (id, extracted_at) VALUES (?1, ?2)", &[text(id), text(day)]).map(|_| ())
    }

    /// The indexed sessions whose notes pass has not run, with their journal files, oldest first.
    pub fn sessions_to_extract(&self) -> Result<Vec<(StoredSession, String)>> {
        let done: Vec<String> = self.rows("SELECT id FROM extracted_session", &[])?.iter().map(|r| s(r, 0)).collect();
        let rows = self.rows("SELECT id, project, started_at, title, indexed_through, journal FROM session ORDER BY started_at", &[])?;
        Ok(rows.iter().filter(|r| !done.contains(&s(r, 0))).map(|r| (StoredSession { id: s(r, 0), project: s(r, 1), started_at: s(r, 2), title: s(r, 3), indexed_through: i(r, 4) as u64 }, s(r, 5))).collect())
    }

    /// Adds to a counter that `umbra memory stats` shows.
    /// @param name - the counter
    /// @param by - how much to add
    pub fn bump_stat(&self, name: &str, by: i64) -> Result<()> {
        let changed = self.exec("UPDATE memory_stat SET value = value + ?2 WHERE name = ?1", &[text(name), Value::Integer(by)])?;
        if changed == 0 {
            self.exec("INSERT INTO memory_stat (name, value) VALUES (?1, ?2)", &[text(name), Value::Integer(by)])?;
        }
        Ok(())
    }

    /// Returns the counts `umbra memory stats` prints: sessions, windows, notes by status, and
    /// every counter.
    pub fn stats(&self) -> Result<Vec<(String, i64)>> {
        let mut out = Vec::new();
        for (label, sql) in [("sessions", "SELECT count(*) FROM session"), ("windows", "SELECT count(*) FROM chunk_meta"), ("notes", "SELECT count(*) FROM note"), ("active notes", "SELECT count(*) FROM note WHERE status = 'active'"), ("candidate notes", "SELECT count(*) FROM note WHERE status = 'candidate'"), ("uses", "SELECT count(*) FROM note_use")] {
            out.push((label.to_string(), self.rows(sql, &[])?.first().map(|r| i(r, 0)).unwrap_or(0)));
        }
        for row in self.rows("SELECT name, value FROM memory_stat ORDER BY name", &[])? {
            out.push((s(&row, 0), i(&row, 1)));
        }
        Ok(out)
    }

    /// Lists every indexed session, newest first.
    pub fn sessions(&self) -> Result<Vec<StoredSession>> {
        Ok(self.rows("SELECT id, project, started_at, title, indexed_through FROM session ORDER BY started_at DESC", &[])?.iter().map(|r| StoredSession { id: s(r, 0), project: s(r, 1), started_at: s(r, 2), title: s(r, 3), indexed_through: i(r, 4) as u64 }).collect())
    }

    /// Asks the engine for one vector, to learn whether the embedding model is installed.
    pub fn embedding_works(&self) -> bool {
        self.has_vector_column() && self.rows("SELECT length(embed('search_query: probe'))", &[]).is_ok()
    }

    /// The source session of each note whose search row is one of these.
    /// @param chunk_ids - search table row ids
    pub fn note_sources(&self, chunk_ids: &[i64]) -> Result<std::collections::HashMap<i64, String>> {
        let mut out = std::collections::HashMap::new();
        for id in chunk_ids {
            if let Some(row) = self.rows("SELECT source_session FROM note WHERE chunk_id = ?1", &[Value::Integer(*id)])?.first() {
                out.insert(*id, s(row, 0));
            }
        }
        Ok(out)
    }

    /// Fills in each note's search keywords from its search row, the words after `KEYWORDS_MARK`.
    /// A note written without keywords keeps none.
    /// @param notes - the notes, changed in place
    pub fn fill_keywords(&self, notes: &mut [Note]) -> Result<()> {
        let ids: Vec<Value> = notes.iter().map(|n| Value::Integer(n.chunk_id)).collect();
        let mut found = std::collections::HashMap::new();
        for batch in ids.chunks(200) {
            let marks = (1..=batch.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(", ");
            for row in self.rows(&format!("SELECT rowid, body FROM mem_chunk WHERE rowid IN ({marks})"), batch)? {
                if let Some((_, words)) = s(&row, 1).split_once(crate::models::memory::KEYWORDS_MARK) {
                    found.insert(i(&row, 0), words.trim_end_matches(')').to_string());
                }
            }
        }
        for note in notes.iter_mut() {
            if let Some(words) = found.remove(&note.chunk_id) {
                note.keywords = words;
            }
        }
        Ok(())
    }

    /// The notes that could be pinned (preference and convention, active or candidate, written by
    /// the notes pass) that the rule check has not read yet, or that an earlier version kept with the
    /// verdict `rule`, in every project, oldest first.
    pub fn unchecked_pinnable(&self) -> Result<Vec<Note>> {
        let sql = "SELECT id, scope, project, kind, body, origin, source_session, created_at, status, chunk_id FROM note WHERE kind IN ('preference', 'convention') AND status IN ('active', 'candidate') AND origin = 'extractor' AND id NOT IN (SELECT note_id FROM note_check WHERE verdict <> 'rule') ORDER BY id";
        let mut notes: Vec<Note> = self.rows(sql, &[])?.iter().map(|r| Note { id: i(r, 0), scope: s(r, 1), project: s(r, 2), kind: s(r, 3), body: s(r, 4), origin: s(r, 5), source_session: s(r, 6), created_at: s(r, 7), status: s(r, 8), chunk_id: i(r, 9), keywords: String::new() }).collect();
        self.fill_keywords(&mut notes)?;
        Ok(notes)
    }

    /// What the person said in a session: its user windows in order, up to `limit` characters.
    /// @param session_id - the session
    /// @param limit - the most characters
    pub fn session_user_text(&self, session_id: &str, limit: usize) -> Result<String> {
        let chunks: Vec<i64> = self.rows("SELECT chunk_id FROM chunk_meta WHERE session_id = ?1 ORDER BY seq_from", &[text(session_id)])?.iter().map(|r| i(r, 0)).collect();
        let mut bodies = std::collections::HashMap::new();
        for batch in chunks.chunks(200) {
            let marks = (1..=batch.len()).map(|n| format!("?{n}")).collect::<Vec<_>>().join(", ");
            let params: Vec<Value> = batch.iter().map(|c| Value::Integer(*c)).collect();
            for row in self.rows(&format!("SELECT rowid, body, role FROM mem_chunk WHERE rowid IN ({marks})"), &params)? {
                if s(&row, 2) == "user" {
                    bodies.insert(i(&row, 0), s(&row, 1));
                }
            }
        }
        let said: Vec<String> = chunks.iter().filter_map(|c| bodies.remove(c)).collect();
        Ok(said.join("\n").chars().take(limit).collect())
    }

    /// The titles of some sessions: the start of the first message the user typed in each. One
    /// lookup by id for up to 200 sessions.
    /// @param sessions - the session ids
    pub fn session_titles(&self, sessions: &[String]) -> Result<std::collections::HashMap<String, String>> {
        let mut titles = std::collections::HashMap::new();
        for batch in sessions.chunks(200) {
            let marks = (1..=batch.len()).map(|n| format!("?{n}")).collect::<Vec<_>>().join(", ");
            let params: Vec<Value> = batch.iter().map(|id| text(id)).collect();
            for row in self.rows(&format!("SELECT id, title FROM session WHERE id IN ({marks})"), &params)? {
                titles.insert(s(&row, 0), s(&row, 1));
            }
        }
        Ok(titles)
    }

    /// Writes what the rule check decided about a note: its kind, its text and its keywords, in
    /// a new search row, and the verdict, so the note is not checked again.
    /// @param note - the note as stored
    /// @param change - the new kind, text, hash and keywords, and the verdict
    /// @param vectors - true to store a vector with the new search row
    pub fn apply_rule_check(&self, note: &Note, change: &RuleCheckChange, vectors: bool) -> Result<()> {
        self.in_write(|| {
            self.exec("DELETE FROM mem_chunk WHERE rowid = ?1", &[Value::Integer(note.chunk_id)])?;
            let chunk = self.next_chunk_id()?;
            let facet = if note.scope == "global" { "global" } else { note.project.as_str() };
            let searched = if change.keywords.trim().is_empty() { change.body.clone() } else { format!("{}{}{})", change.body, crate::models::memory::KEYWORDS_MARK, change.keywords.trim()) };
            let day: String = note.created_at.chars().take(10).collect();
            insert_chunk(&self.conn(), chunk, &searched, facet, "note", &day, vectors)?;
            self.exec("UPDATE note SET kind = ?2, body = ?3, hash = ?4, chunk_id = ?5 WHERE id = ?1", &[Value::Integer(note.id), text(&change.kind), text(&change.body), text(&change.hash), Value::Integer(chunk)])?;
            self.exec("DELETE FROM note_check WHERE note_id = ?1", &[Value::Integer(note.id)])?;
            self.exec("INSERT INTO note_check (note_id, verdict, checked_at) VALUES (?1, ?2, ?3)", &[Value::Integer(note.id), text(&change.verdict), text(&change.day)])?;
            Ok(())
        })
    }

    /// The verdict the rule check wrote for a note, or None when it has not checked it.
    /// @param note_id - the note
    pub fn note_verdict(&self, note_id: i64) -> Result<Option<String>> {
        Ok(self.rows("SELECT verdict FROM note_check WHERE note_id = ?1", &[Value::Integer(note_id)])?.first().map(|r| s(r, 0)))
    }

    /// Replaces the verdict the rule check wrote for a note, leaving the note as it is.
    /// @param note_id - the note
    /// @param verdict - the new verdict
    /// @param day - today
    pub fn set_note_verdict(&self, note_id: i64, verdict: &str, day: &str) -> Result<()> {
        self.in_write(|| {
            self.exec("DELETE FROM note_check WHERE note_id = ?1", &[Value::Integer(note_id)])?;
            self.exec("INSERT INTO note_check (note_id, verdict, checked_at) VALUES (?1, ?2, ?3)", &[Value::Integer(note_id), text(verdict), text(day)])?;
            Ok(())
        })
    }

    /// Merges the search table into one saved segment. The first search of each process loads the
    /// table's segments and replays the rows written since the last merge, so a store with many
    /// small writes is slow to search once until it is merged.
    pub fn compact(&self) -> Result<()> {
        self.in_write(|| self.exec("INSERT INTO mem_chunk(mem_chunk) VALUES('compact')", &[]).map(|_| ()))
    }

    /// Adds `written` windows to the count since the last merge, and merges the search table when
    /// the count reaches `every`. Returns true when it merged.
    /// @param written - windows just stored
    /// @param every - the count that starts a merge
    pub fn compact_when_due(&self, written: u64, every: u64) -> Result<bool> {
        let due = self.in_write(|| {
            self.bump_stat("windows_since_compact", written as i64)?;
            let due = self.rows("SELECT value FROM memory_stat WHERE name = 'windows_since_compact'", &[])?.first().map(|r| i(r, 0)).unwrap_or(0) as u64 >= every;
            if due {
                self.exec("UPDATE memory_stat SET value = 0 WHERE name = 'windows_since_compact'", &[])?;
                self.bump_stat("compactions", 1)?;
            }
            Ok(due)
        })?;
        if due {
            self.compact()?;
        }
        Ok(due)
    }

    /// True when the search table was created with a vector column, which a store built with
    /// `vectors = "off"` does not have until it is built again.
    pub fn has_vector_column(&self) -> bool {
        self.rows("SELECT sql FROM sqlite_master WHERE name = 'mem_chunk'", &[]).ok().and_then(|rows| rows.first().map(|r| s(r, 0))).is_some_and(|sql| sql.contains("dims"))
    }
}

/// The first bytes of an encrypted Inillucent file.
const ENCRYPTED_MAGIC: &[u8] = b"INLCRYPT";

/// True when a file starts the way an encrypted Inillucent database does.
/// @param path - the store file
pub fn file_is_encrypted(path: &Path) -> bool {
    use std::io::Read;
    let mut start = [0u8; ENCRYPTED_MAGIC.len()];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut start)).is_ok() && start == ENCRYPTED_MAGIC
}

/// Reads an encryption key from Inillucent key text. A public key is refused: it can create a
/// store, and nothing Umbra does with that store afterwards could open it.
/// @param text - the key text
pub fn parse_key(text: &str) -> std::result::Result<EncryptionKey, &'static str> {
    if text.trim().starts_with("ml-kem-1024-public:") {
        return Err("an ML-KEM-1024 public key cannot open a store. Use the private key");
    }
    let key = EncryptionKey::parse(text);
    match key.problem() {
        Some(why) => Err(why),
        None if key.is_empty() => Err("the key is empty"),
        None => Ok(key),
    }
}

/// True when the embedding model is installed and loads, asked of an empty database in memory so
/// the answer needs no store.
pub fn embedding_model_works() -> bool {
    let Ok(db) = Database::open_with(":memory:", OpenOptions::default()) else { return false };
    let id = db.session().session();
    db.session_as(id).query_all("SELECT length(embed('search_query: probe'))", &[]).is_ok()
}

/// Writes one row of the search table, with a vector when asked.
/// @param conn - the connection
/// @param id - the row id
/// @param body - the text
/// @param project - the project facet
/// @param role - the role facet
/// @param day - the day facet
/// @param vectors - true to store `embed('search_document: ' || body)`
fn insert_chunk(conn: &inillucent::Connection, id: i64, body: &str, project: &str, role: &str, day: &str, vectors: bool) -> Result<()> {
    let sql = if vectors {
        "INSERT INTO mem_chunk (rowid, body, project, role, day, vector) VALUES (?1, ?2, ?3, ?4, ?5, embed('search_document: ' || ?2))"
    } else {
        "INSERT INTO mem_chunk (rowid, body, project, role, day) VALUES (?1, ?2, ?3, ?4, ?5)"
    };
    conn.execute(sql, &[Value::Integer(id), text(body), text(project), text(role), text(day)]).map_err(|e| anyhow!("writing a memory window: {e}"))?;
    Ok(())
}

/// Builds ` AND column IN (?n, ...)` and adds the values to the parameters.
/// @param column - the column
/// @param values - the values
/// @param params - the parameter list, extended
fn in_list<'a>(column: &str, values: impl Iterator<Item = &'a str>, params: &mut Vec<Value>) -> String {
    let mut marks = Vec::new();
    for value in values {
        params.push(text(value));
        marks.push(format!("?{}", params.len()));
    }
    if marks.is_empty() { String::new() } else { format!(" AND {column} IN ({})", marks.join(", ")) }
}

/// A text parameter.
/// @param value - the text
fn text(value: &str) -> Value {
    Value::Text(value.to_string())
}

/// Reads a text cell, or "" for anything else.
/// @param row - the row
/// @param index - the column
fn s(row: &[Value], index: usize) -> String {
    match row.get(index) {
        Some(Value::Text(t)) => t.clone(),
        Some(Value::Integer(n)) => n.to_string(),
        _ => String::new(),
    }
}

/// Reads an integer cell, or 0.
/// @param row - the row
/// @param index - the column
fn i(row: &[Value], index: usize) -> i64 {
    match row.get(index) {
        Some(Value::Integer(n)) => *n,
        Some(Value::Real(x)) => *x as i64,
        _ => 0,
    }
}

/// Reads a number cell, or 0.
/// @param row - the row
/// @param index - the column
fn f(row: &[Value], index: usize) -> f64 {
    match row.get(index) {
        Some(Value::Real(x)) => *x,
        Some(Value::Integer(n)) => *n as f64,
        _ => 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A store in a fresh folder for one test.
    /// @param name - the test's name
    fn scratch(name: &str) -> MemoryStore {
        let dir = std::env::temp_dir().join(format!("umbra-memory-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        MemoryStore::open(&dir.join("memory.rdb")).unwrap()
    }

    #[test]
    fn windows_and_notes_are_stored_found_and_counted() {
        let store = scratch("store");
        let session = StoredSession { id: "s1".into(), project: "/p".into(), started_at: "2026-11-20".into(), title: "retry policy".into(), indexed_through: 0 };
        store.upsert_session(&session, "j").unwrap();
        let windows = vec![Window { body: "user: use three retries with a 2 second base delay".into(), role: "user".into(), seq_from: 1, seq_to: 1, global: false }];
        store.insert_windows("s1", "/p", "2026-11-20", &windows, false).unwrap();
        let note = Note { scope: "project".into(), project: "/p".into(), kind: "convention".into(), body: "Money is integer cents.".into(), origin: "user_command".into(), created_at: "2026-11-21".into(), status: "active".into(), ..Note::default() };
        store.insert_note(&note, "h1", "2026-11-21", false).unwrap();
        let stats = store.stats().unwrap();
        assert!(stats.contains(&("windows".to_string(), 1)), "{stats:?}");
        let projects = vec!["/p".to_string()];
        let hits = store.search(&SearchSpec { words: "retries delay", vector_text: None, question: None, projects: &projects, roles: &[], k: 10 }).unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].title, "retry policy");
        assert_eq!(store.notes(&["active"], &projects).unwrap().len(), 1);
        let path = store.path().to_path_buf();
        drop(store);
        let again = MemoryStore::open(&path).unwrap();
        assert_eq!(again.notes(&["active"], &projects).unwrap().len(), 1);
        assert!(again.stats().unwrap().contains(&("notes".to_string(), 1)));
    }

    #[test]
    fn a_store_without_vectors_has_no_vector_column_and_still_finds_windows_after_a_merge() {
        let dir = std::env::temp_dir().join(format!("umbra-memory-novec-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let store = MemoryStore::open_with(&dir.join("memory.rdb"), &TableOptions { vectors: false, ..TableOptions::default() }, None).unwrap();
        assert!(!store.has_vector_column());
        let session = StoredSession { id: "s1".into(), project: "/p".into(), started_at: "2026-11-20".into(), title: "retry policy".into(), indexed_through: 0 };
        store.upsert_session(&session, "j").unwrap();
        let windows = vec![Window { body: "user: use three retries with a 2 second base delay".into(), role: "user".into(), seq_from: 1, seq_to: 1, global: false }];
        store.insert_windows("s1", "/p", "2026-11-20", &windows, false).unwrap();
        assert!(!store.compact_when_due(1, 2).unwrap(), "merged before the count was reached");
        assert!(store.compact_when_due(1, 2).unwrap(), "did not merge at the count");
        let projects = vec!["/p".to_string()];
        let hits = store.search(&SearchSpec { words: "retries delay", vector_text: None, question: None, projects: &projects, roles: &[], k: 10 }).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(store.stats().unwrap().contains(&("compactions".to_string(), 1)));
    }
}
