//! The recall service: one search over memory that serves the inject step, the `recall` tool and
//! `umbra memory search`. It needs no model call. It runs a keyword search, adds a vector search
//! and a cross encoder rerank when they are installed and turned on, drops hits under the
//! confidence threshold, and cuts the rest to the item count and the token budget.

use anyhow::Result;

use crate::models::memory::{MemoryConfig, RecallItem, RecallLimits, RecallScope};
use crate::repositories::memory_repository::{MemoryStore, SearchSpec};
use crate::utils::tokens::estimate_text_tokens;

/// What the search may use on this machine, decided once when the store is opened.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct SearchFeatures {
    pub vectors: bool,
    pub rerank: bool,
}

/// The roles a search reads, by the `records` setting.
/// @param records - `raw_and_notes`, `raw_only` or `notes_only`
fn roles_for(records: &str) -> &'static [&'static str] {
    match records {
        "raw_only" => &["user", "assistant", "tool", "summary"],
        "notes_only" => &["note"],
        _ => &[],
    }
}

/// The projects a search reads, by the `scope` setting. An empty list reads every project.
/// @param config - the memory settings
/// @param scope - the current project and whether every project is asked for
fn projects_for(config: &MemoryConfig, scope: &RecallScope) -> Vec<String> {
    if scope.all_projects || config.scope == "all" {
        return Vec::new();
    }
    if config.scope == "project" { vec![scope.project.clone()] } else { vec![scope.project.clone(), "global".into()] }
}

/// The keyword query: the words of the text with the characters Inillucent's search table reads
/// as operators turned into spaces, in lower case so `AND`, `NOT` and `NEAR` are plain words.
/// @param text - what to search for
pub fn keyword_query(text: &str) -> String {
    let cleaned: String = text.chars().take(2000).map(|c| if c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | '/') { c } else { ' ' }).collect();
    cleaned.split_whitespace().map(|w| w.trim_matches(|c: char| matches!(c, '.' | '-' | '/')).to_lowercase()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Searches memory and returns the items worth showing, best first.
/// @param store - the memory store
/// @param config - the memory settings
/// @param features - whether vectors and the reranker are used
/// @param query - the user's words, or the model's search words
/// @param scope - the current project and whether every project is read
/// @param limits - the item count, token budget and threshold
pub fn recall(store: &MemoryStore, config: &MemoryConfig, features: SearchFeatures, query: &str, scope: &RecallScope, limits: &RecallLimits) -> Result<Vec<RecallItem>> {
    let mut text = query.to_string();
    if config.query == "message_and_project" {
        text.push(' ');
        text.push_str(scope.project.rsplit('/').next().unwrap_or(""));
    }
    let words = keyword_query(&text);
    let question: String = query.chars().take(1000).collect();
    let projects = projects_for(config, scope);
    let spec = SearchSpec { words: &words, vector_text: features.vectors.then_some(question.as_str()), question: features.rerank.then_some(question.as_str()), projects: &projects, roles: roles_for(&config.records), k: config.k };
    let hits = search_with_fallback(store, &spec)?;
    let hidden = store.hidden_note_chunks()?;
    let forgotten = store.forgotten()?;
    let mut items: Vec<RecallItem> = hits.into_iter().filter(|h| !hidden.contains(&h.id) && !super::note_service::is_forgotten(&h.body, &forgotten)).collect();
    apply_recency(&mut items, config.recency_half_life_days);
    items.retain(|item| threshold_value(config, item) >= limits.min_confidence);
    Ok(within_budget(items, limits))
}

/// Runs a search, and when the reranked or vector search fails (the model is missing or will not
/// load) runs it again with keywords only, so memory degrades to BM25 instead of failing.
/// @param store - the memory store
/// @param spec - the search
fn search_with_fallback(store: &MemoryStore, spec: &SearchSpec) -> Result<Vec<RecallItem>> {
    match store.search(spec) {
        Ok(hits) => Ok(hits),
        Err(_) if spec.vector_text.is_some() || spec.question.is_some() => store.search(&SearchSpec { vector_text: None, question: None, ..spec.clone() }),
        Err(error) => Err(error),
    }
}

/// The number the threshold is compared with: the reranker's score when `threshold_on` is
/// `rerank` and the reranker ran, otherwise the search's confidence.
/// @param config - the memory settings
/// @param item - the hit
fn threshold_value(config: &MemoryConfig, item: &RecallItem) -> f64 {
    if config.threshold_on == "rerank" && item.reranked { item.score } else { item.confidence }
}

/// Halves each item's score and confidence every `half_life` days of age, then orders by score.
/// @param items - the hits
/// @param half_life - days, or 0 for no recency term
fn apply_recency(items: &mut [RecallItem], half_life: f64) {
    if half_life <= 0.0 {
        return;
    }
    let now = super::now_seconds();
    for item in items.iter_mut() {
        let age = crate::utils::dates::days_since(&item.day, now) as f64;
        let factor = 0.5f64.powf(age / half_life);
        item.score *= factor;
        item.confidence *= factor;
    }
    items.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
}

/// Keeps the best items up to the item count and the token budget.
/// @param items - the hits, best first
/// @param limits - the item count and budget
fn within_budget(items: Vec<RecallItem>, limits: &RecallLimits) -> Vec<RecallItem> {
    let mut used = 0u64;
    let mut out = Vec::new();
    for item in items {
        let cost = estimate_text_tokens(&item.body) + 24;
        if out.len() >= limits.max_items || (used + cost > limits.budget_tokens as u64 && !out.is_empty()) {
            break;
        }
        if cost > limits.budget_tokens as u64 {
            continue;
        }
        used += cost;
        out.push(item);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_keyword_query_has_no_search_operators() {
        assert_eq!(keyword_query("What did we \"decide\" about rel* AND retries? LIS-7Q"), "what did we decide about rel and retries lis-7q");
    }
}
