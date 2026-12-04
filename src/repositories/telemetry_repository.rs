//! The files of the anonymous usage statistics, all in `~/.umbra/telemetry/`:
//!
//! | File | What it holds |
//! |---|---|
//! | `id.txt` | the random client id; its creation time gives `install_age` |
//! | `breadcrumb.txt` | the last feature that started, for `app_crash` |
//! | `crash.txt` | present after a panic, until the next start sends `app_crash` |
//! | `spool-<pid>-<n>.jsonl` | request bodies waiting to be posted, one a line |
//! | `sending-<pid>-<name>` | a spool a process claimed and is posting |
//! | `sent.jsonl` | in debug mode, a copy of every body posted |
//!
//! Two processes never post the same spool: a process claims a file by renaming it to a name with
//! its own process id, and a rename only succeeds once.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use sha2::{Digest, Sha256};

use crate::models::telemetry::Breadcrumb;
use crate::utils::paths::umbra_home;

/// A spool another process wrote is left alone this long, so its writer can claim it first.
const SPOOL_GRACE: Duration = Duration::from_secs(30);
/// A claimed spool whose process died while posting is taken over after this long.
const SENDING_GRACE: Duration = Duration::from_secs(10 * 60);

/// The folder that holds the telemetry files.
pub fn telemetry_folder() -> PathBuf {
    umbra_home().join("telemetry")
}

/// A new random client id: 32 hex characters from the time, the process id and a stack address.
/// It names no account and no machine.
fn new_client_id() -> String {
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let marker = 0u8;
    let seed = format!("{nanos}:{}:{:p}", std::process::id(), &marker);
    let digest = Sha256::digest(seed.as_bytes());
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// The client id and when it was made. The first call makes `id.txt`; the flag is then true.
/// @param folder - the telemetry folder
pub fn client_id(folder: &Path) -> (String, SystemTime, bool) {
    let file = folder.join("id.txt");
    if let Ok(text) = fs::read_to_string(&file) {
        let id = text.trim().to_string();
        if !id.is_empty() {
            let made = fs::metadata(&file).and_then(|m| m.created().or_else(|_| m.modified())).unwrap_or_else(|_| SystemTime::now());
            return (id, made, false);
        }
    }
    let id = new_client_id();
    let _ = fs::create_dir_all(folder);
    let _ = fs::write(&file, format!("{id}\n"));
    (id, SystemTime::now(), true)
}

/// Writes the breadcrumb file.
/// @param folder - the telemetry folder
/// @param crumb - the last feature that started
pub fn write_breadcrumb(folder: &Path, crumb: &Breadcrumb) {
    let _ = fs::create_dir_all(folder);
    let _ = fs::write(folder.join("breadcrumb.txt"), crumb.to_text());
}

/// Reads the breadcrumb file, or an empty breadcrumb when there is none.
/// @param folder - the telemetry folder
pub fn read_breadcrumb(folder: &Path) -> Breadcrumb {
    Breadcrumb::from_text(&fs::read_to_string(folder.join("breadcrumb.txt")).unwrap_or_default())
}

/// Leaves the mark that says this process crashed. Called from the panic hook.
/// @param folder - the telemetry folder
pub fn mark_crash(folder: &Path) {
    let _ = fs::create_dir_all(folder);
    let _ = fs::write(folder.join("crash.txt"), "panic\n");
}

/// True when an earlier process left a crash mark. The mark is removed, so one crash is reported
/// once.
/// @param folder - the telemetry folder
pub fn take_crash_mark(folder: &Path) -> bool {
    let file = folder.join("crash.txt");
    file.exists() && fs::remove_file(&file).is_ok()
}

/// Writes bodies to a new spool file of this process and returns its path.
/// @param folder - the telemetry folder
/// @param bodies - the request bodies, one JSON object each
pub fn write_spool(folder: &Path, bodies: &[String]) -> Option<PathBuf> {
    if bodies.is_empty() {
        return None;
    }
    let _ = fs::create_dir_all(folder);
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let file = folder.join(format!("spool-{}-{nanos}.jsonl", std::process::id()));
    replace_lines(&file, bodies);
    file.exists().then_some(file)
}

/// Claims one spool file for this process by renaming it. Returns the new path, or None when
/// another process claimed it first.
/// @param file - the spool file
pub fn claim(file: &Path) -> Option<PathBuf> {
    let name = file.file_name()?.to_string_lossy().into_owned();
    let base = name.strip_prefix("sending-").and_then(|rest| rest.split_once('-')).map(|(_, base)| base.to_string()).unwrap_or(name);
    let to = file.with_file_name(format!("sending-{}-{base}", std::process::id()));
    fs::rename(file, &to).ok().map(|_| to)
}

/// How long ago a file was last written.
/// @param file - the file
fn age_of(file: &Path) -> Duration {
    fs::metadata(file).and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).unwrap_or_default()
}

/// True for a spool file another process left and nobody is posting.
/// @param file - a file in the telemetry folder
fn is_leftover(file: &Path) -> bool {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if !name.ends_with(".jsonl") {
        return false;
    }
    let mine = format!("-{}-", std::process::id());
    if name.starts_with("spool-") {
        return !name.starts_with(&format!("spool{mine}")) && age_of(file) >= SPOOL_GRACE;
    }
    name.starts_with("sending-") && !name.starts_with(&format!("sending{mine}")) && age_of(file) >= SENDING_GRACE
}

/// Claims every spool that earlier processes left. Returns the claimed files.
/// @param folder - the telemetry folder
pub fn claim_leftovers(folder: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(folder) else { return Vec::new() };
    entries.flatten().map(|e| e.path()).filter(|p| p.is_file() && is_leftover(p)).filter_map(|p| claim(&p)).collect()
}

/// The non empty lines of a file.
/// @param file - the file
pub fn read_lines(file: &Path) -> Vec<String> {
    fs::read_to_string(file).unwrap_or_default().lines().filter(|l| !l.trim().is_empty()).map(str::to_string).collect()
}

/// Writes a file whole through a temporary file, so a process that stops part way leaves the old
/// file. No lines removes the file.
/// @param file - the file
/// @param lines - the lines it holds
pub fn replace_lines(file: &Path, lines: &[String]) {
    if lines.is_empty() {
        let _ = fs::remove_file(file);
        return;
    }
    let text: String = lines.iter().map(|l| format!("{l}\n")).collect();
    let temp = file.with_extension("tmp");
    if fs::write(&temp, text).is_ok() && fs::rename(&temp, file).is_err() {
        let _ = fs::remove_file(&temp);
    }
}

/// Appends a body to `sent.jsonl`, the copy debug mode keeps.
/// @param folder - the telemetry folder
/// @param body - the body that was posted
pub fn append_sent(folder: &Path, body: &str) {
    let _ = fs::create_dir_all(folder);
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(folder.join("sent.jsonl")) {
        let _ = writeln!(file, "{body}");
    }
}
