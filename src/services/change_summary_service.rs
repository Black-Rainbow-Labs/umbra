//! The files a command changed (task-2766, E35). Before the first command of a session the
//! working directory is walked and each file's size and modified time are kept, with the bytes of
//! each file up to 256 KB (at most 32 MB in all). After each command the walk is repeated and the
//! files that differ are listed in the command's result: `A` for a new file, `D` for a deleted one,
//! and `M` for a changed one with how many lines changed and whether the line endings, the byte
//! order mark or the final newline changed. A working directory with more than 5,000 files turns
//! the list off for the session.

use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use std::time::SystemTime;

use super::finish_check_service::is_code_path;

/// Folders that are never walked.
const SKIPPED: [&str; 5] = [".git", "node_modules", "target", ".venv", "__pycache__"];
/// More files than this turns the list off.
pub const MAX_FILES: usize = 5000;
/// Files up to this size keep their bytes, so their changes can be counted.
const MAX_KEPT_FILE: u64 = 256 * 1024;
/// The most bytes kept for the whole working directory.
const MAX_KEPT_TOTAL: usize = 32 * 1024 * 1024;
/// The most entries in one result; the rest are counted.
const MAX_ENTRIES: usize = 8;

/// One file as the last walk saw it.
#[derive(Debug, Clone, Default)]
pub struct FileEntry {
    size: u64,
    modified: Option<SystemTime>,
    /// The file's bytes, when it is small enough to keep.
    bytes: Option<Vec<u8>>,
}

/// Every file of the working directory as the last walk saw it, by path from the working
/// directory with forward slashes.
#[derive(Debug, Clone, Default)]
pub struct Snapshot {
    files: BTreeMap<String, FileEntry>,
    kept: usize,
}

/// Counts of one changed text file.
#[derive(Debug, Clone, Default, PartialEq)]
struct TextFacts {
    crlf: usize,
    lf: usize,
    bom: bool,
    final_newline: bool,
}

/// Walks the working directory and returns its snapshot, or None when it holds more than
/// `MAX_FILES` files.
/// @param root - the working directory
pub fn take_snapshot(root: &Path) -> Option<Snapshot> {
    walk(root, &Snapshot::default())
}

/// Walks the working directory again and returns the new snapshot with the entries to show for
/// what changed since `old`. None when the directory now holds more than `MAX_FILES` files.
/// @param root - the working directory
/// @param old - the snapshot before the command
pub fn changes_since(root: &Path, old: &Snapshot) -> Option<(Snapshot, Vec<String>)> {
    let new = walk(root, old)?;
    let mut entries = Vec::new();
    for (path, entry) in &new.files {
        match old.files.get(path) {
            None => entries.push(format!("A {path}")),
            Some(before) if !same_stamp(before, entry) => entries.extend(describe_modified(path, before, entry)),
            Some(_) => {}
        }
    }
    entries.extend(old.files.keys().filter(|p| !new.files.contains_key(*p)).map(|p| format!("D {p}")));
    entries.sort_by(|a, b| a[2..].cmp(&b[2..]));
    Some((new, limit_entries(entries)))
}

/// The runs of non ASCII characters on the lines a command added to each modified file that the
/// file did not hold before (E38), as the index of the file's entry and the run. At most
/// `MAX_RUNS` runs a file.
/// @param old - the snapshot before the command
/// @param new - the snapshot after it
/// @param entries - the entries `changes_since` returned for the two snapshots
pub fn new_text_runs(old: &Snapshot, new: &Snapshot, entries: &[String]) -> Vec<(usize, String)> {
    let mut runs = Vec::new();
    for (index, entry) in entries.iter().enumerate() {
        let Some(rest) = entry.strip_prefix("M ") else { continue };
        let path = rest.split(": ").next().unwrap_or(rest);
        let before = old.files.get(path).and_then(|e| e.bytes.as_ref());
        let after = new.files.get(path).and_then(|e| e.bytes.as_ref());
        if let (Some(before), Some(after)) = (before, after) {
            runs.extend(added_runs(before, after).into_iter().take(MAX_RUNS).map(|run| (index, run)));
        }
    }
    runs
}

/// Leaves out the entry of each file the command only appended to with `>>` and names (E44):
/// the new bytes start with the old ones, the old ones end with a newline, the added lines use
/// the file's line ending, and the entry has no new non ASCII run. The runs' entry indexes are
/// moved to match the shorter list.
/// @param old - the snapshot before the command
/// @param new - the snapshot after it
/// @param entries - the entries `changes_since` returned
/// @param runs - the runs `new_text_runs` returned for those entries
/// @param command - the command text the model sent
pub fn drop_named_appends(old: &Snapshot, new: &Snapshot, entries: Vec<String>, runs: Vec<(usize, String)>, command: &str) -> (Vec<String>, Vec<(usize, String)>) {
    if !command.contains(">>") {
        return (entries, runs);
    }
    let mut kept = Vec::new();
    let mut moved = Vec::new();
    for (index, entry) in entries.into_iter().enumerate() {
        let has_run = runs.iter().any(|(i, _)| *i == index);
        if !has_run && is_named_append(old, new, &entry, command) {
            continue;
        }
        moved.extend(runs.iter().filter(|(i, _)| *i == index).map(|(_, run)| (kept.len(), run.clone())));
        kept.push(entry);
    }
    (kept, moved)
}

/// Returns true when an entry is an `M` entry for a file whose name the command contains and
/// whose new bytes are its old bytes with whole lines added at the end in the same line ending.
/// @param old - the snapshot before the command
/// @param new - the snapshot after it
/// @param entry - one entry, such as "M log.txt: 1 line added at line 20"
/// @param command - the command text
fn is_named_append(old: &Snapshot, new: &Snapshot, entry: &str, command: &str) -> bool {
    let Some(rest) = entry.strip_prefix("M ") else { return false };
    let path = rest.split(": ").next().unwrap_or(rest);
    let name = path.rsplit('/').next().unwrap_or(path);
    if !command.contains(name) {
        return false;
    }
    let before = old.files.get(path).and_then(|e| e.bytes.as_ref());
    let after = new.files.get(path).and_then(|e| e.bytes.as_ref());
    let (Some(before), Some(after)) = (before, after) else { return false };
    if before.is_empty() || !before.ends_with(b"\n") || !after.starts_with(before) || is_binary(after) {
        return false;
    }
    let added = &after[before.len()..];
    let crlf_file = before.ends_with(b"\r\n");
    let lines_end_alike = added.split_inclusive(|b| *b == b'\n').all(|line| line.ends_with(b"\n") && line.ends_with(b"\r\n") == crlf_file);
    lines_end_alike && !added.starts_with(&[0xEF, 0xBB, 0xBF])
}

/// The most new non ASCII runs named for one file.
const MAX_RUNS: usize = 5;

/// The distinct runs of non ASCII characters on the added lines of a text file that do not appear
/// anywhere in its old bytes.
/// @param old - the bytes before
/// @param new - the bytes after
fn added_runs(old: &[u8], new: &[u8]) -> Vec<String> {
    if is_binary(old) || is_binary(new) {
        return Vec::new();
    }
    let old_text = String::from_utf8_lossy(old);
    let new_lines = lines_of(new);
    let difference = line_difference(&lines_of(old), &new_lines);
    let mut runs: Vec<String> = Vec::new();
    if difference.added == 0 {
        return runs;
    }
    for place in &difference.places {
        let Some(line) = new_lines.get(place - 1) else { continue };
        for run in non_ascii_runs(&String::from_utf8_lossy(line)) {
            if !old_text.contains(&run) && !runs.contains(&run) {
                runs.push(run);
            }
        }
    }
    runs
}

/// The test names that added definition lines give in each modified code file (E57), in file order
/// and without repeats.
/// @param old - the snapshot before the command
/// @param new - the snapshot after it
/// @param entries - the entries `changes_since` returned for the two snapshots
pub fn added_test_names(old: &Snapshot, new: &Snapshot, entries: &[String]) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for entry in entries {
        let Some(rest) = entry.strip_prefix("M ") else { continue };
        let path = rest.split(": ").next().unwrap_or(rest);
        let before = old.files.get(path).and_then(|e| e.bytes.as_ref());
        let after = new.files.get(path).and_then(|e| e.bytes.as_ref());
        if let (Some(before), Some(after)) = (before, after) {
            for name in test_definitions_added(path, before, after) {
                if !names.contains(&name) {
                    names.push(name);
                }
            }
        }
    }
    names
}

/// The names defined on the lines a change added to a code file that name a test: a definition
/// (`def`, `function`, `fn`, `func`, `class`) whose name starts with "test" in any case, or any
/// definition in a test file (E57).
/// @param path - the file's path, with forward slashes
/// @param old - the bytes before
/// @param new - the bytes after
pub fn test_definitions_added(path: &str, old: &[u8], new: &[u8]) -> Vec<String> {
    if !is_code_path(path) || is_binary(old) || is_binary(new) {
        return Vec::new();
    }
    let test_file = is_test_path(path);
    let new_lines = lines_of(new);
    let difference = line_difference(&lines_of(old), &new_lines);
    if difference.added == 0 {
        return Vec::new();
    }
    let defined = difference.places.iter().filter_map(|place| new_lines.get(place - 1)).filter_map(|line| defined_name(&String::from_utf8_lossy(line)));
    defined.filter(|name| test_file || name.to_ascii_lowercase().starts_with("test")).collect()
}

/// The name a line defines with `def`, `function`, `fn`, `func` or `class`, after any of
/// `export`, `default`, `async` and `pub`, or None.
/// @param line - the text of one line
fn defined_name(line: &str) -> Option<String> {
    let mut rest = line.trim_start();
    while let Some(after) = ["export ", "default ", "async ", "pub "].iter().find_map(|word| rest.strip_prefix(word)) {
        rest = after.trim_start();
    }
    let after = ["def ", "function ", "fn ", "func ", "class "].iter().find_map(|word| rest.strip_prefix(word))?.trim_start();
    let name: String = after.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
    let starts_well = name.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_');
    starts_well.then_some(name)
}

/// Returns true for a test file by its path: the file name starts with `test_`, or ends with
/// `_test`, `.test` or `.spec` before its extension, or a folder is named `test`, `tests` or
/// `__tests__`.
/// @param path - the file's path, with forward slashes
fn is_test_path(path: &str) -> bool {
    let mut parts: Vec<&str> = path.split('/').collect();
    let file = parts.pop().unwrap_or(path);
    let stem = file.rsplit_once('.').map_or(file, |(stem, _)| stem);
    let named = file.starts_with("test_") || stem.ends_with("_test") || stem.ends_with(".test") || stem.ends_with(".spec");
    named || parts.iter().any(|folder| matches!(*folder, "test" | "tests" | "__tests__"))
}

/// Splits a line into its runs of consecutive non ASCII characters.
/// @param line - the text of one line
pub fn non_ascii_runs(line: &str) -> Vec<String> {
    let mut runs = Vec::new();
    let mut current = String::new();
    for c in line.chars() {
        if c.is_ascii() {
            if !current.is_empty() {
                runs.push(std::mem::take(&mut current));
            }
        } else {
            current.push(c);
        }
    }
    if !current.is_empty() {
        runs.push(current);
    }
    runs
}

/// Keeps the first `MAX_ENTRIES` entries and adds "and N more" for the rest.
/// @param entries - the entries, in order
fn limit_entries(mut entries: Vec<String>) -> Vec<String> {
    if entries.len() > MAX_ENTRIES {
        let more = entries.len() - MAX_ENTRIES;
        entries.truncate(MAX_ENTRIES);
        entries.push(format!("and {more} more"));
    }
    entries
}

/// Returns true when a file's size and modified time are what they were.
/// @param before - the entry from the earlier walk
/// @param after - the entry from this walk
fn same_stamp(before: &FileEntry, after: &FileEntry) -> bool {
    before.size == after.size && before.modified == after.modified
}

/// Walks the directory into a snapshot. A file whose size and modified time match `old` reuses
/// its kept bytes; any other small file is read.
/// @param root - the working directory
/// @param old - the earlier snapshot
fn walk(root: &Path, old: &Snapshot) -> Option<Snapshot> {
    let mut found: Vec<(String, u64, Option<SystemTime>)> = Vec::new();
    collect(root, "", &mut found)?;
    let mut snapshot = Snapshot::default();
    for (path, size, modified) in found {
        let entry = match old.files.get(&path) {
            Some(before) if before.size == size && before.modified == modified => before.clone(),
            _ => FileEntry { size, modified, bytes: None },
        };
        let bytes = entry.bytes.or_else(|| read_small(root, &path, size, snapshot.kept));
        snapshot.kept += bytes.as_ref().map_or(0, Vec::len);
        snapshot.files.insert(path, FileEntry { size, modified, bytes });
    }
    Some(snapshot)
}

/// Reads a file's bytes when it is small enough and the total budget allows it.
/// @param root - the working directory
/// @param path - the file's path from the working directory
/// @param size - the file's size
/// @param kept - the bytes kept so far
fn read_small(root: &Path, path: &str, size: u64, kept: usize) -> Option<Vec<u8>> {
    if size > MAX_KEPT_FILE || kept + size as usize > MAX_KEPT_TOTAL {
        return None;
    }
    std::fs::read(root.join(path)).ok()
}

/// Lists every file under a folder with its size and modified time. None when there are more
/// than `MAX_FILES`.
/// @param dir - the folder
/// @param prefix - its path from the working directory
/// @param found - the list being filled
fn collect(dir: &Path, prefix: &str, found: &mut Vec<(String, u64, Option<SystemTime>)>) -> Option<()> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Some(()) };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let path = if prefix.is_empty() { name.clone() } else { format!("{prefix}/{name}") };
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            if !SKIPPED.contains(&name.as_str()) {
                collect(&entry.path(), &path, found)?;
            }
        } else if kind.is_file() {
            let meta = entry.metadata().ok();
            found.push((path, meta.as_ref().map_or(0, |m| m.len()), meta.and_then(|m| m.modified().ok())));
            if found.len() > MAX_FILES {
                return None;
            }
        }
    }
    Some(())
}

/// The entry for a file whose size or modified time changed, or None when its bytes did not
/// change. A file without kept bytes, or a binary file, is listed with no counts.
/// @param path - the file's path
/// @param before - the earlier entry
/// @param after - the new entry
fn describe_modified(path: &str, before: &FileEntry, after: &FileEntry) -> Option<String> {
    let (Some(old), Some(new)) = (&before.bytes, &after.bytes) else { return Some(format!("M {path}")) };
    if old == new {
        return None;
    }
    if is_binary(old) || is_binary(new) {
        return Some(format!("M {path}"));
    }
    let parts = text_change_parts(old, new);
    Some(if parts.is_empty() { format!("M {path}") } else { format!("M {path}: {}", parts.join("; ")) })
}

/// Returns true when the bytes look like a binary file: a zero byte in the first 8,000.
/// @param bytes - the file's bytes
fn is_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8000).any(|b| *b == 0)
}

/// Describes how a text file changed: lines changed, added and removed (compared without their
/// line ends), a change of line endings, and a byte order mark or final newline added or removed.
/// @param old - the bytes before
/// @param new - the bytes after
fn text_change_parts(old: &[u8], new: &[u8]) -> Vec<String> {
    let (before, after) = (text_facts(old), text_facts(new));
    let difference = line_difference(&lines_of(old), &lines_of(new));
    let (added, removed) = (difference.added, difference.removed);
    let changed = added.min(removed);
    let mut counts = Vec::new();
    for (count, word) in [(changed, "changed"), (added - changed, "added"), (removed - changed, "removed")] {
        if count > 0 {
            counts.push(format!("{count} {} {word}", if count == 1 { "line" } else { "lines" }));
        }
    }
    let mut parts = Vec::new();
    if !counts.is_empty() {
        parts.push(format!("{} {}", counts.join(", "), line_places(&difference.places)));
    }
    parts.extend(ending_change(&before, &after));
    if before.bom != after.bom {
        parts.push(format!("byte order mark {}", if after.bom { "added" } else { "removed" }));
    }
    if before.final_newline != after.final_newline {
        parts.push(format!("final newline {}", if after.final_newline { "added" } else { "removed" }));
    }
    parts
}

/// Describes a change of line endings, such as "line endings LF -> CRLF on 1743 lines".
/// @param before - the facts before
/// @param after - the facts after
fn ending_change(before: &TextFacts, after: &TextFacts) -> Option<String> {
    if after.crlf > before.crlf && after.lf < before.lf {
        return Some(format!("line endings LF -> CRLF on {} lines", (after.crlf - before.crlf).min(before.lf - after.lf)));
    }
    if after.lf > before.lf && after.crlf < before.crlf {
        return Some(format!("line endings CRLF -> LF on {} lines", (after.lf - before.lf).min(before.crlf - after.crlf)));
    }
    None
}

/// Counts a text's CRLF and LF line ends and notes its byte order mark and final newline.
/// @param bytes - the file's bytes
fn text_facts(bytes: &[u8]) -> TextFacts {
    let crlf = bytes.windows(2).filter(|w| w == b"\r\n").count();
    let newlines = bytes.iter().filter(|b| **b == b'\n').count();
    TextFacts { crlf, lf: newlines - crlf, bom: bytes.starts_with(&[0xEF, 0xBB, 0xBF]), final_newline: bytes.ends_with(b"\n") }
}

/// Splits a text into lines without their line ends or a leading byte order mark.
/// @param bytes - the file's bytes
fn lines_of(bytes: &[u8]) -> Vec<&[u8]> {
    let body = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let mut lines: Vec<&[u8]> = body.split(|b| *b == b'\n').map(|l| l.strip_suffix(b"\r").unwrap_or(l)).collect();
    if body.ends_with(b"\n") {
        lines.pop();
    }
    lines
}

/// The lines added and removed between two texts, and where the file changed.
#[derive(Debug, Default)]
struct LineDifference {
    added: usize,
    removed: usize,
    /// The line numbers in the new text where it changed: each added line, or the line after a
    /// removal when nothing was added (E35b).
    places: Vec<usize>,
}

/// Says where a file changed, such as "at lines 9, 42-44, 75 and 47 more": runs of line numbers
/// are joined into ranges and the first five ranges are named (task-2766, E35b).
/// @param places - the line numbers, in order
fn line_places(places: &[usize]) -> String {
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for &line in places {
        match ranges.last_mut() {
            Some((_, end)) if *end + 1 == line => *end = line,
            _ => ranges.push((line, line)),
        }
    }
    let named: Vec<String> = ranges.iter().take(5).map(|(a, b)| if a == b { a.to_string() } else { format!("{a}-{b}") }).collect();
    let rest: usize = ranges.iter().skip(5).map(|(a, b)| b - a + 1).sum();
    let word = if places.len() == 1 { "line" } else { "lines" };
    let more = if rest > 0 { format!(" and {rest} more") } else { String::new() };
    format!("at {word} {}{more}", named.join(", "))
}

/// Counts the lines added and removed between two texts: the lines after the common start and
/// end, matched as a multiset, so a moved line counts as unchanged. Also notes where they are.
/// @param old - the lines before
/// @param new - the lines after
fn line_difference(old: &[&[u8]], new: &[&[u8]]) -> LineDifference {
    let start = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let end = old[start..].iter().rev().zip(new[start..].iter().rev()).take_while(|(a, b)| a == b).count();
    let mut counts: HashMap<&[u8], i64> = HashMap::new();
    for line in &old[start..old.len() - end] {
        *counts.entry(line).or_default() += 1;
    }
    let mut places = Vec::new();
    for (offset, line) in new[start..new.len() - end].iter().enumerate() {
        let count = counts.entry(line).or_default();
        if *count > 0 {
            *count -= 1;
        } else {
            places.push(start + offset + 1);
        }
    }
    let removed = counts.values().filter(|c| **c > 0).sum::<i64>() as usize;
    let added = places.len();
    if added == 0 && removed > 0 {
        places.push(start + 1);
    }
    LineDifference { added, removed, places }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A scratch working directory for one test.
    /// @param name - the test name
    fn workspace(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("umbra-changes-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Writes a file and moves its modified time on, so the walk always sees the write.
    /// @param path - the file
    /// @param bytes - the content
    fn write(path: &Path, bytes: &[u8]) {
        std::fs::write(path, bytes).unwrap();
        let later = SystemTime::now() + std::time::Duration::from_secs(5);
        std::fs::File::options().write(true).open(path).unwrap().set_modified(later).unwrap();
    }

    #[test]
    fn lists_the_lines_line_endings_marks_and_files_a_command_changed() {
        let dir = workspace("kinds");
        let rows: String = (1..=60).map(|i| format!("row {i}\n")).collect();
        write(&dir.join("rows.mjs"), rows.as_bytes());
        let make: String = (1..=20).map(|i| format!("line {i}\n")).collect();
        write(&dir.join("Makefile"), make.as_bytes());
        write(&dir.join("bom.txt"), b"\xEF\xBB\xBFkey=1\n");
        write(&dir.join("gone.js"), b"x\n");
        write(&dir.join("same.txt"), b"same\n");
        let before = take_snapshot(&dir).unwrap();
        let edited: String = (1..=60).map(|i| if i <= 50 { format!("ROW {i}\n") } else { format!("row {i}\n") }).collect();
        write(&dir.join("rows.mjs"), edited.as_bytes());
        write(&dir.join("Makefile"), format!("{}extra\r\n", make.replace('\n', "\r\n")).as_bytes());
        write(&dir.join("bom.txt"), b"key=1\n");
        std::fs::remove_file(dir.join("gone.js")).unwrap();
        std::fs::create_dir_all(dir.join("out")).unwrap();
        write(&dir.join("out/report.json"), b"{}");
        write(&dir.join("same.txt"), b"same\n");
        let (after, entries) = changes_since(&dir, &before).unwrap();
        assert_eq!(entries, ["M Makefile: 1 line added at line 21; line endings LF -> CRLF on 20 lines", "M bom.txt: byte order mark removed", "D gone.js", "A out/report.json", "M rows.mjs: 50 lines changed at lines 1-50"]);
        let (_, nothing) = changes_since(&dir, &after).unwrap();
        assert!(nothing.is_empty(), "a command that changes nothing lists nothing");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_named_append_with_the_file_line_ending_is_left_out_and_other_changes_stay() {
        let dir = workspace("appends");
        write(&dir.join("log.txt"), b"step 1\n");
        write(&dir.join("crlf.txt"), b"a\r\n");
        write(&dir.join("other.txt"), b"x\n");
        let before = take_snapshot(&dir).unwrap();
        write(&dir.join("log.txt"), b"step 1\nstep 2\n");
        write(&dir.join("crlf.txt"), b"a\r\nb\n");
        write(&dir.join("other.txt"), b"x\ny\n");
        let (after, entries) = changes_since(&dir, &before).unwrap();
        let command = "echo step 2 >> log.txt && echo b >> crlf.txt && echo y > tmp && cat tmp >> \"$F\"";
        let (kept, runs) = drop_named_appends(&before, &after, entries.clone(), vec![(2, "é".into())], command);
        assert_eq!(kept, ["M crlf.txt: 1 line added at line 2", "M other.txt: 1 line added at line 2"], "a LF line on a CRLF file and a file the command does not name stay");
        assert_eq!(runs, [(1, "é".to_string())], "the run moves with its entry");
        let (unchanged, _) = drop_named_appends(&before, &after, entries.clone(), Vec::new(), "printf 'step 2\\n' > log.txt");
        assert_eq!(unchanged, entries, "a command without >> keeps every entry");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn names_the_non_ascii_runs_a_change_added_that_the_file_did_not_hold() {
        let dir = workspace("runs");
        write(&dir.join("locales.json"), "{\n  \"en\": \"Language\",\n  \"ja\": \"言語\",\n  \"zh\": \"语言\"\n}\n".as_bytes());
        let before = take_snapshot(&dir).unwrap();
        write(&dir.join("locales.json"), "{\n  \"en\": \"Language\",\n  \"ja\": \"語誀と地域 🌍\",\n  \"zh\": \"语言\"\n}\n".as_bytes());
        let (after, entries) = changes_since(&dir, &before).unwrap();
        assert_eq!(new_text_runs(&before, &after, &entries), [(0, "語誀と地域".to_string()), (0, "🌍".to_string())]);
        write(&dir.join("locales.json"), "{\n  \"en\": \"Language\",\n  \"ja\": \"语言\",\n  \"zh\": \"语言\"\n}\n".as_bytes());
        let (last, entries) = changes_since(&dir, &after).unwrap();
        assert!(new_text_runs(&after, &last, &entries).is_empty(), "a run the file already held is not new");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn scattered_changes_name_their_lines() {
        let old: Vec<String> = (1..=300).map(|i| format!("line {i}")).collect();
        let mut new = old.clone();
        for i in (8..300).step_by(33) {
            new[i] = format!("edited {i}");
        }
        let (o, n) = (old.join("\n") + "\n", new.join("\n") + "\n");
        assert_eq!(text_change_parts(o.as_bytes(), n.as_bytes()), ["9 lines changed at lines 9, 42, 75, 108, 141 and 4 more"]);
        let removed = old[..299].join("\n") + "\n";
        assert_eq!(text_change_parts(o.as_bytes(), removed.as_bytes()), ["1 line removed at line 300"]);
    }

    #[test]
    fn a_final_newline_and_a_binary_file() {
        let dir = workspace("binary");
        write(&dir.join("a.txt"), b"one\ntwo");
        write(&dir.join("b.bin"), b"\x00\x01\x02");
        let before = take_snapshot(&dir).unwrap();
        write(&dir.join("a.txt"), b"one\ntwo\n");
        write(&dir.join("b.bin"), b"\x00\x01\x03");
        let (_, entries) = changes_since(&dir, &before).unwrap();
        assert_eq!(entries, ["M a.txt: final newline added", "M b.bin"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn more_than_eight_entries_are_counted_and_a_big_folder_turns_the_list_off() {
        let dir = workspace("many");
        let before = take_snapshot(&dir).unwrap();
        for i in 0..12 {
            write(&dir.join(format!("f{i:02}.txt")), b"x");
        }
        let (_, entries) = changes_since(&dir, &before).unwrap();
        assert_eq!(entries.len(), 9);
        assert_eq!(entries[8], "and 4 more");
        for i in 0..=MAX_FILES {
            std::fs::write(dir.join(format!("g{i}.txt")), b"").unwrap();
        }
        assert!(take_snapshot(&dir).is_none(), "more than 5,000 files");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_the_test_names_on_added_lines_only() {
        let old = b"def low_stock_items(items):
    pass
def test_low_stock_below_threshold():
    pass
";
        let new = b"def low_stock_items(items):
    pass
def test_low_stock_below_threshold():
    pass
def test_low_stock_includes_threshold():
    pass
def helper():
    pass
class TestParse:
    pass
";
        assert_eq!(test_definitions_added("run_tests.py", old, new), ["test_low_stock_includes_threshold", "TestParse"]);
        assert_eq!(test_definitions_added("tests/helpers.py", old, new), ["test_low_stock_includes_threshold", "helper", "TestParse"], "every definition in a test file");
        assert!(test_definitions_added("notes.txt", old, new).is_empty(), "not a code file");
        assert!(test_definitions_added("run_tests.py", new, new).is_empty(), "nothing added");
        assert_eq!(test_definitions_added("src/a.test.mjs", b"", b"export async function check() {}
"), ["check"]);
    }

    #[test]
    fn knows_a_test_file_by_its_path() {
        for path in ["test_x.py", "x_test.go", "src/x.test.js", "src/x.spec.ts", "tests/x.py", "src/__tests__/x.js", "test/a.mjs"] {
            assert!(is_test_path(path), "{path}");
        }
        for path in ["run_tests.py", "src/contest.py", "testing/x.py", "src/x.js"] {
            assert!(!is_test_path(path), "{path}");
        }
    }
}
