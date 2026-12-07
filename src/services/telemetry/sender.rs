//! Posting of request bodies. Every body is written to a spool file before it is posted, and a
//! body leaves the file only once GA4 accepted it, so a process that exits or fails part way
//! leaves the rest for the next start. GA4 refuses a body older than 72 hours, so those are
//! dropped.

use std::path::{Path, PathBuf};

use super::payload::{now_micros, timestamp_of};
use crate::repositories::telemetry_repository::{append_sent, claim, read_lines, replace_lines};
use crate::utils::http::{http_agent, post_json};

/// GA4 refuses an event whose `timestamp_micros` is older than this (72 hours).
const OLDEST_MICROS: i64 = 72 * 60 * 60 * 1_000_000;
/// How long one request may take, in seconds.
const REQUEST_TIMEOUT_SECONDS: u64 = 5;

/// How a body reaches the network.
pub trait Transport: Send + Sync {
    /// Posts one JSON body. Any 2xx status is a success. Returns the reason when it fails.
    /// @param url - the endpoint with its query
    /// @param body - the JSON body
    fn post(&self, url: &str, body: &str) -> Result<(), String>;
}

/// The transport that posts over HTTPS with Umbra's own HTTP client.
pub struct HttpTransport;

impl Transport for HttpTransport {
    /// Posts one body with a 5 second limit.
    /// @param url - the endpoint with its query
    /// @param body - the JSON body
    fn post(&self, url: &str, body: &str) -> Result<(), String> {
        let value: serde_json::Value = serde_json::from_str(body).map_err(|e| e.to_string())?;
        let reply = post_json(&http_agent(REQUEST_TIMEOUT_SECONDS), url, &[], &value)?;
        if (200..300).contains(&reply.status) { Ok(()) } else { Err(format!("HTTP {}", reply.status)) }
    }
}

/// Where bodies go and how they get there.
pub struct Target {
    /// The endpoint with the measurement id and the secret.
    pub url: String,
    /// The telemetry folder.
    pub folder: PathBuf,
    /// Debug mode: keep a copy of each body in `sent.jsonl` and say how each post went.
    pub debug: bool,
    pub transport: Box<dyn Transport>,
}

/// True when GA4 will still take a body.
/// @param body - a request body
/// @param now - the time now in microseconds
fn still_wanted(body: &str, now: i64) -> bool {
    let at = timestamp_of(body);
    at > 0 && now - at < OLDEST_MICROS
}

/// Posts one body, keeps the debug copy, and says in debug mode how it went.
/// @param target - where it goes
/// @param body - the body
fn post_one(target: &Target, body: &str) -> bool {
    let result = target.transport.post(&target.url, body);
    if target.debug {
        append_sent(&target.folder, body);
        match &result {
            Ok(()) => eprintln!("umbra telemetry: posted {} bytes", body.len()),
            Err(problem) => eprintln!("umbra telemetry: post failed: {problem}"),
        }
    }
    result.is_ok()
}

/// Posts every body of a claimed spool file in order. A posted body is removed from the file at
/// once; the first failure stops, and what is left is renamed back to a spool for a later start.
/// @param target - where bodies go
/// @param file - a spool file this process claimed
pub fn drain(target: &Target, file: &Path) {
    let now = now_micros();
    let mut left: Vec<String> = read_lines(file).into_iter().filter(|b| still_wanted(b, now)).collect();
    while let Some(body) = left.first() {
        if !post_one(target, body) {
            break;
        }
        left.remove(0);
        replace_lines(file, &left);
    }
    if left.is_empty() {
        let _ = std::fs::remove_file(file);
        return;
    }
    replace_lines(file, &left);
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if let Some((_, base)) = name.strip_prefix("sending-").and_then(|rest| rest.split_once('-')) {
        let _ = std::fs::rename(file, file.with_file_name(base));
    }
}

/// Claims a spool file this process wrote and posts it.
/// @param target - where bodies go
/// @param file - the spool file
pub fn claim_and_drain(target: &Target, file: &Path) {
    if let Some(claimed) = claim(file) {
        drain(target, &claimed);
    }
}
