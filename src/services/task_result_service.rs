//! The result of a `task` call (tasks/umbra-sub-agents-tdd.md, section 6.6): a first line Umbra
//! writes, the child's report, the lines of each file place the report cites, copied by Umbra, the
//! files the child changed, and the commands it ran after its last change. The parts Umbra writes
//! are facts it saw, so a report can be checked against them.

use std::path::Path;

use regex::Regex;

use crate::models::sub_agent::{AgentKind, ChildCommand, ChildOutcome};

/// The most lines one excerpt holds.
const EXCERPT_LINES: usize = 80;

/// The most commands the `after the last change` line lists.
const AFTER_CHANGE_COMMANDS: usize = 3;

/// The most characters of one command shown in the `after the last change` line.
const COMMAND_CHARS: usize = 160;

/// One place a report cites: a file and a line range, 1 based and inclusive.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CitedPlace {
    /// The path as the report wrote it.
    pub path: String,
    /// The first line.
    pub start: usize,
    /// The last line.
    pub end: usize,
}

/// Builds the whole result text for the parent. The excerpts are cut first when the result would
/// pass `limit` characters, so the observation template never cuts a result in the middle.
/// @param agent - the agent that ran
/// @param outcome - what the child handed back
/// @param report_chars - the most characters of the report kept
/// @param excerpt_chars - the most characters of excerpts
/// @param cwd - the working directory, where cited paths are read
/// @param limit - the most characters of the whole result
/// @param saved_report - where the whole report was saved when it was cut, if it was
pub fn compose_result(agent: AgentKind, outcome: &ChildOutcome, report_chars: usize, excerpt_chars: usize, cwd: &Path, limit: usize, saved_report: Option<&str>) -> String {
    let head = first_line(agent, outcome);
    let report = cut_report(&outcome.report, report_chars);
    let saved = saved_report.map(|path| format!("\n(the whole report is in {path})")).unwrap_or_default();
    let observed = observed_lines(agent, &outcome.commands).join("\n");
    let fixed = format!("{head}\nreport (the sub agent's own account):\n{report}{saved}\n\n{observed}");
    let room = limit.saturating_sub(fixed.chars().count() + 40).min(excerpt_chars);
    let excerpts = read_excerpts(&cited_places(&outcome.report), cwd, room);
    match excerpts.is_empty() {
        true => fixed,
        false => format!("{head}\nreport (the sub agent's own account):\n{report}{saved}\nexcerpts (copied from the files by Umbra):\n{excerpts}\n{observed}"),
    }
}

/// The first line: agent, status, commands run and how many failed, and the time.
/// @param agent - the agent that ran
/// @param outcome - what the child handed back
pub fn first_line(agent: AgentKind, outcome: &ChildOutcome) -> String {
    let failed = outcome.commands.iter().filter(|c| c.returncode != 0).count();
    let failed_text = if failed > 0 { format!(" ({failed} failed)") } else { String::new() };
    let noun = if outcome.commands.len() == 1 { "command" } else { "commands" };
    format!("sub agent: {}, {}, {} {noun}{failed_text}, {:.0} s", agent.name(), outcome.status.label(), outcome.commands.len(), outcome.seconds)
}

/// Keeps a report of at most `max` characters: a longer one keeps its first three quarters and its
/// last quarter, with a note between them.
/// @param report - the child's report
/// @param max - the most characters
pub fn cut_report(report: &str, max: usize) -> String {
    let report = report.trim();
    let count = report.chars().count();
    if count <= max {
        return report.to_string();
    }
    let head: String = report.chars().take(max * 3 / 4).collect();
    let tail: String = report.chars().skip(count - max / 4).collect();
    format!("{head}\n[... {} characters of the report left out ...]\n{tail}", count - head.chars().count() - tail.chars().count())
}

/// Finds the `path:line` and `path:start-end` places a report cites, in order, without repeats.
/// A path needs a dot or a slash, so a time such as `10:30` is not a place.
/// @param report - the child's report
pub fn cited_places(report: &str) -> Vec<CitedPlace> {
    let pattern = Regex::new(r"([A-Za-z0-9_./\\-]*[./\\][A-Za-z0-9_./\\-]*[A-Za-z0-9_]):(\d+)(?:-(\d+))?").expect("place pattern");
    let mut places: Vec<CitedPlace> = Vec::new();
    for found in pattern.captures_iter(report) {
        let path = found[1].trim_start_matches("./").to_string();
        let start: usize = found[2].parse().unwrap_or(0);
        let end: usize = found.get(3).and_then(|m| m.as_str().parse().ok()).unwrap_or(start).max(start);
        let place = CitedPlace { path, start: start.max(1), end: end.max(1) };
        if !places.contains(&place) {
            places.push(place);
        }
    }
    places
}

/// Copies the lines of each place from the files, up to `EXCERPT_LINES` lines each and `room`
/// characters in all. A place outside the working directory is skipped, and one whose file or
/// lines do not exist is listed as not found.
/// @param places - the cited places
/// @param cwd - the working directory
/// @param room - the most characters in all
pub fn read_excerpts(places: &[CitedPlace], cwd: &Path, room: usize) -> String {
    let mut out = String::new();
    for place in places {
        let Some(text) = excerpt_for(place, cwd) else { continue };
        if out.chars().count() + text.chars().count() > room {
            let left = room.saturating_sub(out.chars().count());
            if left > 200 {
                out.push_str(&text.chars().take(left).collect::<String>());
                out.push_str("\n[excerpts cut at the limit]\n");
            }
            break;
        }
        out.push_str(&text);
    }
    out.trim_end().to_string()
}

/// The excerpt of one place, or None when the path leaves the working directory.
/// @param place - the place
/// @param cwd - the working directory
fn excerpt_for(place: &CitedPlace, cwd: &Path) -> Option<String> {
    let relative = place.path.replace('\\', "/");
    if relative.starts_with('/') || relative.split('/').any(|part| part == "..") || relative.contains(':') {
        return None;
    }
    let range = if place.end > place.start { format!("{}-{}", place.start, place.end) } else { place.start.to_string() };
    let Ok(content) = std::fs::read_to_string(cwd.join(&relative)) else {
        return Some(format!("not found: {}:{range} (no such file)\n", place.path));
    };
    let lines: Vec<&str> = content.lines().collect();
    if place.start > lines.len() {
        return Some(format!("not found: {}:{range} (the file has {} lines)\n", place.path, lines.len()));
    }
    let end = place.end.min(lines.len()).min(place.start + EXCERPT_LINES - 1);
    let body = lines[place.start - 1..end].join("\n");
    Some(format!("--- {}:{range}\n{body}\n", place.path))
}

/// The lines Umbra writes from what it saw: `changed`, and when something changed, the commands
/// after the last change with their return codes. A read only child that changed a file gets a
/// warning.
/// @param agent - the agent that ran
/// @param commands - the child's commands in order
pub fn observed_lines(agent: AgentKind, commands: &[ChildCommand]) -> Vec<String> {
    let changed = changed_files(commands);
    if changed.is_empty() {
        return vec!["changed: none".into()];
    }
    let warning = if agent.read_only() { "warning: files changed during a read only sub task\n" } else { "" };
    let mut lines = vec![format!("{warning}changed: {}", changed.join(", "))];
    lines.push(after_last_change(commands));
    lines
}

/// Every file the child's commands changed, in order, without repeats.
/// @param commands - the child's commands
pub fn changed_files(commands: &[ChildCommand]) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    for entry in commands.iter().flat_map(|c| c.changed.iter()) {
        if !files.contains(entry) {
            files.push(entry.clone());
        }
    }
    files
}

/// The `after the last change` line: up to three commands run after the last command that
/// changed a file, each with its return code.
/// @param commands - the child's commands
fn after_last_change(commands: &[ChildCommand]) -> String {
    let last = commands.iter().rposition(|c| !c.changed.is_empty()).unwrap_or(0);
    let after: Vec<&ChildCommand> = commands[last + 1..].iter().collect();
    if after.is_empty() {
        return "after the last change: no command ran after the last change".into();
    }
    let shown: Vec<String> = after.iter().rev().take(AFTER_CHANGE_COMMANDS).rev().map(|c| format!("`{}` returned {}", short_command(&c.command), c.returncode)).collect();
    format!("after the last change: {}", shown.join("; "))
}

/// The first line of a command, cut to `COMMAND_CHARS` characters.
/// @param command - the command text
fn short_command(command: &str) -> String {
    let first = command.lines().next().unwrap_or("").trim();
    let cut: String = first.chars().take(COMMAND_CHARS).collect();
    if cut.chars().count() < first.chars().count() || command.lines().count() > 1 { format!("{cut} ...") } else { cut }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::sub_agent::ChildStatus;

    /// An outcome with the given report and commands.
    fn outcome(report: &str, commands: Vec<ChildCommand>) -> ChildOutcome {
        ChildOutcome { status: ChildStatus::Done, report: report.into(), commands, steps: 3, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cost: 0.0, seconds: 4.2, journal: String::new() }
    }

    /// A command with a return code and changed files.
    fn command(text: &str, code: i64, changed: &[&str]) -> ChildCommand {
        ChildCommand { command: text.into(), returncode: code, changed: changed.iter().map(|s| s.to_string()).collect() }
    }

    #[test]
    fn places_are_found_in_order_without_times() {
        let places = cited_places("See src/a.rs:3-5 and lib/b.py:9, at 10:30, again src/a.rs:3-5.");
        assert_eq!(places, vec![CitedPlace { path: "src/a.rs".into(), start: 3, end: 5 }, CitedPlace { path: "lib/b.py".into(), start: 9, end: 9 }]);
    }

    #[test]
    fn excerpts_copy_the_lines_and_name_missing_places() {
        let dir = std::env::temp_dir().join(format!("umbra-excerpts-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.txt"), "one\ntwo\nthree\nfour\n").unwrap();
        let text = read_excerpts(&cited_places("a.txt:2-3 and a.txt:9 and ../x.txt:1 and b.txt:1"), &dir, 6000);
        let _ = std::fs::remove_dir_all(&dir);
        assert!(text.contains("--- a.txt:2-3\ntwo\nthree"));
        assert!(text.contains("not found: a.txt:9 (the file has 4 lines)"));
        assert!(text.contains("not found: b.txt:1 (no such file)"));
        assert!(!text.contains("x.txt"));
    }

    #[test]
    fn the_observed_lines_show_a_failing_check_after_a_change() {
        let commands = vec![command("cat a.py", 0, &[]), command("edit a.py", 0, &["M a.py"]), command("python -m pytest -q", 1, &[])];
        let result = compose_result(AgentKind::General, &outcome("Fixed it. The tests pass.", commands), 2400, 6000, Path::new("."), 20_000, None);
        assert!(result.starts_with("sub agent: general, done, 3 commands (1 failed), 4 s\n"));
        assert!(result.contains("changed: M a.py\nafter the last change: `python -m pytest -q` returned 1"));
    }

    #[test]
    fn a_read_only_child_that_changed_a_file_is_flagged() {
        let lines = observed_lines(AgentKind::Explore, &[command("python x.py", 0, &["A out.txt"])]);
        assert_eq!(lines[0], "warning: files changed during a read only sub task\nchanged: A out.txt");
        assert_eq!(lines[1], "after the last change: no command ran after the last change");
        assert_eq!(observed_lines(AgentKind::Explore, &[]), vec!["changed: none".to_string()]);
    }

    #[test]
    fn a_long_report_keeps_its_start_and_end() {
        let report = format!("{}{}", "a".repeat(300), "z".repeat(100));
        let cut = cut_report(&report, 100);
        assert!(cut.starts_with(&"a".repeat(75)));
        assert!(cut.ends_with(&"z".repeat(25)));
        assert!(cut.contains("300 characters of the report left out"));
    }
}
