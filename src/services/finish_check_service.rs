//! The finish check (task-2617, E3). When the model replies to end its turn right after a
//! command that changed files, with no command run since, it gets one message asking it to run
//! the check that proves the change and to compare the result with each requirement. Once per
//! turn, so it costs at most one extra model call.
//!
//! A change is seen by comparing a fingerprint of the working folder (every file's path, size
//! and modification time) taken just before and just after each command, so only what the
//! command itself changed counts, not Umbra's own trajectory writes between commands. A folder
//! too large to fingerprint quickly is never counted as changed.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::Path;
use std::time::UNIX_EPOCH;

/// The most files fingerprinted before the folder is treated as too large to check.
const MAX_ENTRIES: usize = 20_000;

/// Folders that hold tools' own state, not the user's work.
const SKIPPED_DIRS: [&str; 6] = [".git", "node_modules", "target", "__pycache__", ".venv", ".umbra"];

/// The message the model gets instead of ending its turn.
pub const FINISH_CHECK_TEXT: &str = "You changed files and have not run anything since the last change. Before you reply, run the command that shows the change works (the tests, the program, or a look at the changed output) and check the result against each requirement in the request. Fix anything that does not meet a requirement. Then reply.";

/// The message of the `requirement_check = "message"` setting (task-2712, E32): under 40 tokens.
pub const REQUIREMENT_CHECK_TEXT: &str = "Before you finish, read the request again and run a check for each requirement it states. Fix what fails, then reply.";

/// The message of the `requirement_check = "short"` setting (task-2766, E42): under 40 tokens.
pub const SHORT_TURN_CHECK_TEXT: &str = "Before you finish, try inputs that the request's rules decide but its examples and tests do not show. Run them against your code and fix any result the rules do not allow.";

/// The second wording of the short turn message (task-2766, E46, Fable advice task-2829): one
/// command for every probe, and a rule for an input the request's rules do not settle.
pub const SHORT_TURN_NEAREST_TEXT: &str = "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow.";

/// The third wording (task-2766, E51, Fable advice task-2835): the same as `nearest` except that it
/// asks for inputs the model has not run yet, because the failed cells reran their earlier tests.
pub const SHORT_TURN_UNRUN_TEXT: &str = "Before you finish, write one command that runs the request's examples and inputs its rules decide that you have not run yet. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow.";

/// A requirement check wording (task-2766, E52, Fable advice task-2855), `mirror`.
pub const SHORT_TURN_MIRROR_TEXT: &str = "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and each invalid input it names repeated in every other part of the input. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow.";

/// A requirement check wording (task-2766, E52, Fable advice task-2855), `count`.
pub const SHORT_TURN_COUNT_TEXT: &str = "Before you finish, write one command that runs the request's examples, inputs its rules decide that you have not run yet, and at least five invalid inputs the request does not name. Treat an input the rules do not settle like the nearest input they name, and fix any result the rules do not allow.";

/// A requirement check wording (task-2766, E54, Fable advice task-2936), sent by `changed_only` in a
/// turn that created no source file: the `nearest` text, with a fix allowed only in a file the turn
/// already changed, because a check that led to an edit of another file broke a request that forbade it.
pub const SHORT_TURN_CHANGED_ONLY_TEXT: &str = "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name. Fix a result the rules do not allow only in a file you already changed, and report any other.";

/// A requirement check wording (task-2766, E55, Fable advice task-2952), sent by `changed_names` in a
/// turn that created no source file: the `changed_only` text and one sentence that asks the model to
/// compare the names the request spells out, because new tests copied the shorter names already in a file.
pub const SHORT_TURN_CHANGED_NAMES_TEXT: &str = "Before you finish, write one command that runs the request's examples and inputs its rules decide but its examples do not show. Treat an input the rules do not settle like the nearest input they name. Fix a result the rules do not allow only in a file you already changed, and report any other. Then compare every name the request spells out with the name you wrote.";

/// The most added test names the `changed_listed` message lists (E57).
const MAX_LISTED_NAMES: usize = 20;

/// The fewest list items a request needs before the requirement check message is sent.
const MIN_LISTED_REQUIREMENTS: usize = 5;

/// What the finish check knows about the current turn.
#[derive(Debug, Default)]
pub struct FinishCheck {
    enabled: bool,
    /// The folder's fingerprint just before the running command, or None when it could not be taken.
    before: Option<u64>,
    /// True when the last command changed files.
    changed: bool,
    /// True once the check was asked this turn.
    asked: bool,
    /// The requirement check form: any change in the turn counts, and only a request with a list
    /// of five or more items is checked.
    requirements: bool,
    /// True when the turn's request has a list of five or more items.
    listed: bool,
    /// The short turn form: the most model calls a turn may have used for the message to be sent,
    /// with any change in the turn counting and no list needed (E42).
    max_requests: Option<usize>,
    /// The model calls of the current turn.
    requests: usize,
    /// With the short turn form and `requirement_check_code_only`: the message needs a change to a
    /// source code file in the turn (E42d).
    code_only: bool,
    /// True once the current turn changed a source code file.
    code_changed: bool,
    /// With the short turn form: send `SHORT_TURN_NEAREST_TEXT` in place of `SHORT_TURN_CHECK_TEXT` (E46).
    nearest: bool,
    /// With the short turn form: send `SHORT_TURN_UNRUN_TEXT` (E51).
    unrun: bool,
    /// With the short turn form: send `SHORT_TURN_MIRROR_TEXT` (E52).
    mirror: bool,
    /// With the short turn form: send `SHORT_TURN_COUNT_TEXT` (E52).
    count: bool,
    /// With the short turn form: send `SHORT_TURN_COUNT_TEXT` when the turn created a source file and
    /// `SHORT_TURN_NEAREST_TEXT` otherwise (E52b).
    count_new: bool,
    /// With the short turn form: send `SHORT_TURN_NEAREST_TEXT` when the turn created a source file and
    /// `SHORT_TURN_CHANGED_ONLY_TEXT` otherwise (E54).
    changed_only: bool,
    /// With the short turn form: send `SHORT_TURN_NEAREST_TEXT` when the turn created a source file and
    /// `SHORT_TURN_CHANGED_NAMES_TEXT` otherwise (E55).
    changed_names: bool,
    /// With the short turn form: send `SHORT_TURN_NEAREST_TEXT` when the turn created a source file and
    /// otherwise `SHORT_TURN_CHANGED_ONLY_TEXT`, followed by the test names the turn added when it added
    /// any (E57).
    changed_listed: bool,
    /// The test names defined on lines the current turn added to code files, in order (E57).
    test_names: Vec<String>,
    /// True once the current turn created a source code file that did not exist before.
    code_created: bool,
}

/// The file extensions counted as source code by `requirement_check_code_only`.
const CODE_EXTENSIONS: [&str; 24] = ["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cc", "cpp", "hpp", "cs", "php", "swift", "sh", "ps1", "lua", "pl"];

/// Returns true for a path whose extension is a source code extension.
/// @param path - the file path
pub fn is_code_path(path: &str) -> bool {
    path.rsplit_once('.').is_some_and(|(_, extension)| CODE_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()))
}

impl FinishCheck {
    /// Builds the check, turned on or off.
    /// @param enabled - the `finish_check` setting, false for environments other than local
    /// @param requirements - true for the requirement check form of `requirement_check = "message"`
    pub fn new(enabled: bool, requirements: bool) -> Self {
        FinishCheck { enabled, requirements, ..Default::default() }
    }

    /// Builds the short turn form of the requirement check (E42): one message, once per turn, when
    /// the model ends a turn that changed files within at most `max_requests` model calls.
    /// @param enabled - false for environments other than local or a finish other than reply
    /// @param max_requests - the most model calls the turn may have used
    /// @param code_only - true to send it only when the turn changed a source code file (E42d)
    pub fn short_turn(enabled: bool, max_requests: usize, code_only: bool) -> Self {
        FinishCheck { enabled, requirements: true, max_requests: Some(max_requests), code_only, ..Default::default() }
    }

    /// Returns the check with the wording of `requirement_check_wording` (E46).
    /// @param wording - `probe`, `nearest` or `unrun`
    pub fn with_wording(mut self, wording: &str) -> Self {
        self.nearest = wording == "nearest";
        self.unrun = wording == "unrun";
        self.mirror = wording == "mirror";
        self.count = wording == "count";
        self.count_new = wording == "count_new";
        self.changed_only = wording == "changed_only";
        self.changed_names = wording == "changed_names";
        self.changed_listed = wording == "changed_listed";
        self
    }

    /// Notes that the current turn created a new source code file (E52b).
    pub fn note_code_created(&mut self) {
        self.code_created = true;
    }

    /// Notes that the current turn changed a source code file.
    pub fn note_code_change(&mut self) {
        self.code_changed = true;
    }

    /// Notes the test names an action defined on lines it added to code files (E57).
    /// @param names - the names, in file order
    pub fn note_test_names(&mut self, names: &[String]) {
        for name in names {
            if !self.test_names.contains(name) {
                self.test_names.push(name.clone());
            }
        }
    }

    /// Counts one model call of the current turn.
    pub fn count_request(&mut self) {
        self.requests += 1;
    }

    /// Starts a new turn: forgets the last turn's state and counts the request's list items.
    /// @param task - the request text of the turn
    pub fn start_turn(&mut self, task: &str) {
        self.asked = false;
        self.changed = false;
        self.requests = 0;
        self.code_changed = false;
        self.code_created = false;
        self.test_names.clear();
        self.listed = listed_items(task) >= MIN_LISTED_REQUIREMENTS;
    }

    /// The message the model gets instead of ending its turn. With `changed_listed`, a turn that
    /// created no source file and added test definitions gets the `changed_only` text followed by
    /// the names, so the model compares names it can read (E57).
    pub fn message(&self) -> String {
        let listed = self.max_requests.is_some() && self.changed_listed && !self.code_created && !self.test_names.is_empty();
        if !listed {
            return self.fixed_message().to_string();
        }
        let names: Vec<&str> = self.test_names.iter().take(MAX_LISTED_NAMES).map(String::as_str).collect();
        format!("{SHORT_TURN_CHANGED_ONLY_TEXT} You added these test names in this turn: {}. Compare each one with the name the request spells out for it.", names.join(", "))
    }

    /// The message for every wording whose text does not depend on the turn.
    fn fixed_message(&self) -> &'static str {
        match (self.max_requests, self.requirements) {
            (Some(_), _) if self.count_new && self.code_created => SHORT_TURN_COUNT_TEXT,
            (Some(_), _) if self.count_new => SHORT_TURN_NEAREST_TEXT,
            (Some(_), _) if self.changed_only && self.code_created => SHORT_TURN_NEAREST_TEXT,
            (Some(_), _) if self.changed_only => SHORT_TURN_CHANGED_ONLY_TEXT,
            (Some(_), _) if self.changed_names && self.code_created => SHORT_TURN_NEAREST_TEXT,
            (Some(_), _) if self.changed_names => SHORT_TURN_CHANGED_NAMES_TEXT,
            (Some(_), _) if self.changed_listed && self.code_created => SHORT_TURN_NEAREST_TEXT,
            (Some(_), _) if self.changed_listed => SHORT_TURN_CHANGED_ONLY_TEXT,
            (Some(_), _) if self.count => SHORT_TURN_COUNT_TEXT,
            (Some(_), _) if self.mirror => SHORT_TURN_MIRROR_TEXT,
            (Some(_), _) if self.unrun => SHORT_TURN_UNRUN_TEXT,
            (Some(_), _) if self.nearest => SHORT_TURN_NEAREST_TEXT,
            (Some(_), _) => SHORT_TURN_CHECK_TEXT,
            (None, true) => REQUIREMENT_CHECK_TEXT,
            (None, false) => FINISH_CHECK_TEXT,
        }
    }

    /// Takes the folder's fingerprint just before a command runs.
    /// @param cwd - the working folder
    pub fn before_command(&mut self, cwd: &Path) {
        self.before = if self.enabled { tree_fingerprint(cwd) } else { None };
    }

    /// Records whether the command that just ran changed the folder.
    /// @param cwd - the working folder
    pub fn after_command(&mut self, cwd: &Path) {
        if !self.enabled {
            return;
        }
        let changed = match (self.before.take(), tree_fingerprint(cwd)) {
            (Some(before), Some(after)) => before != after,
            _ => false,
        };
        self.changed = changed || (self.requirements && self.changed);
    }

    /// Returns true when the model's reply should get the check message instead of ending the
    /// turn, and marks the check as asked.
    pub fn should_ask(&mut self) -> bool {
        let allowed = match self.max_requests {
            Some(max) => self.requests <= max && (!self.code_only || self.code_changed),
            None => !self.requirements || self.listed,
        };
        if !self.enabled || self.asked || !self.changed || !allowed {
            return false;
        }
        self.asked = true;
        true
    }
}

/// Counts the lines of a request that start a numbered or bulleted list item.
/// @param task - the request text
fn listed_items(task: &str) -> usize {
    task.lines().filter(|line| is_list_item(line.trim_start())).count()
}

/// Returns true for a line that starts with `1.`, `1)`, `-`, `*` or a bullet, then a space.
/// @param line - the line without its leading spaces
fn is_list_item(line: &str) -> bool {
    let digits = line.chars().take_while(char::is_ascii_digit).count();
    let rest = &line[digits..];
    if digits > 0 {
        return rest.starts_with(". ") || rest.starts_with(") ");
    }
    ["- ", "* ", "• "].iter().any(|mark| rest.starts_with(mark))
}

/// Hashes the path, size and modification time of every file under a folder, in a fixed order.
/// Returns None for a folder with more than `MAX_ENTRIES` files.
/// @param root - the folder
pub fn tree_fingerprint(root: &Path) -> Option<u64> {
    let mut entries: Vec<(String, u64, u128)> = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let Ok(read) = std::fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            let path = entry.path();
            if meta.is_dir() {
                if !SKIPPED_DIRS.iter().any(|name| entry.file_name() == *name) {
                    pending.push(path);
                }
                continue;
            }
            let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
            entries.push((path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned(), meta.len(), modified));
            if entries.len() > MAX_ENTRIES {
                return None;
            }
        }
    }
    entries.sort();
    let mut hasher = DefaultHasher::new();
    entries.hash(&mut hasher);
    Some(hasher.finish())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Makes an empty folder under the system temp folder for one test.
    /// @param name - the test's name
    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("umbra-finish-check-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn asks_once_after_a_command_that_changed_files() {
        let dir = scratch("asks");
        let mut check = FinishCheck::new(true, false);
        check.start_turn("");
        check.before_command(&dir);
        std::fs::write(dir.join("a.txt"), "one").unwrap();
        check.after_command(&dir);
        assert!(check.should_ask(), "a reply right after a change gets the check");
        assert!(!check.should_ask(), "only once per turn");
        check.start_turn("");
        check.before_command(&dir);
        std::fs::write(dir.join("a.txt"), "two!").unwrap();
        check.after_command(&dir);
        std::fs::write(dir.join("written-between-commands.json"), "{}").unwrap();
        check.before_command(&dir);
        check.after_command(&dir);
        assert!(!check.should_ask(), "a command after the change counts as the check, and writes between commands do not count");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn does_not_ask_when_nothing_changed_or_when_off() {
        let dir = scratch("quiet");
        let mut check = FinishCheck::new(true, false);
        check.start_turn("");
        check.before_command(&dir);
        check.after_command(&dir);
        assert!(!check.should_ask());
        let mut off = FinishCheck::new(false, false);
        off.start_turn("");
        off.before_command(&dir);
        std::fs::write(dir.join("b.txt"), "x").unwrap();
        off.after_command(&dir);
        assert!(!off.should_ask());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_requirement_check_asks_only_for_a_listed_request_with_a_change_in_the_turn() {
        let dir = scratch("requirements");
        let listed = "Do this:
1. one
2. two
3. three
- four
* five
";
        let mut check = FinishCheck::new(true, true);
        check.start_turn(listed);
        check.before_command(&dir);
        std::fs::write(dir.join("c.txt"), "x").unwrap();
        check.after_command(&dir);
        check.before_command(&dir);
        check.after_command(&dir);
        assert!(check.should_ask(), "a change earlier in the turn still counts");
        assert_eq!(check.message(), REQUIREMENT_CHECK_TEXT);
        check.start_turn("Fix the bug in a.js");
        check.before_command(&dir);
        std::fs::write(dir.join("c.txt"), "yy").unwrap();
        check.after_command(&dir);
        assert!(!check.should_ask(), "a request without a list of five items is not checked");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_short_turn_check_asks_only_after_a_change_within_its_model_calls() {
        let dir = scratch("short-turn");
        let mut check = FinishCheck::short_turn(true, 3, false);
        check.start_turn("Fix the bug in a.js");
        check.count_request();
        check.before_command(&dir);
        std::fs::write(dir.join("d.txt"), "x").unwrap();
        check.after_command(&dir);
        check.count_request();
        assert!(check.should_ask(), "a change within three model calls is checked, with no list");
        assert_eq!(check.message(), SHORT_TURN_CHECK_TEXT);
        assert_eq!(FinishCheck::short_turn(true, 10, false).with_wording("nearest").message(), SHORT_TURN_NEAREST_TEXT);
        assert_eq!(FinishCheck::short_turn(true, 10, false).with_wording("unrun").message(), SHORT_TURN_UNRUN_TEXT);
        assert_eq!(FinishCheck::short_turn(true, 10, false).with_wording("mirror").message(), SHORT_TURN_MIRROR_TEXT);
        assert_eq!(FinishCheck::short_turn(true, 10, false).with_wording("count").message(), SHORT_TURN_COUNT_TEXT);
        let mut scoped = FinishCheck::short_turn(true, 10, false).with_wording("count_new");
        assert_eq!(scoped.message(), SHORT_TURN_NEAREST_TEXT, "no new source file: the nearest text");
        scoped.note_code_created();
        assert_eq!(scoped.message(), SHORT_TURN_COUNT_TEXT, "a new source file: the count text");
        scoped.start_turn("next");
        assert_eq!(scoped.message(), SHORT_TURN_NEAREST_TEXT, "a new turn forgets it");
        let mut changed_only = FinishCheck::short_turn(true, 10, false).with_wording("changed_only");
        assert_eq!(changed_only.message(), SHORT_TURN_CHANGED_ONLY_TEXT, "no new source file: the changed only text");
        changed_only.note_code_created();
        assert_eq!(changed_only.message(), SHORT_TURN_NEAREST_TEXT, "a new source file: the nearest text, byte for byte");
        changed_only.start_turn("next");
        assert_eq!(changed_only.message(), SHORT_TURN_CHANGED_ONLY_TEXT, "a new turn forgets it");
        let mut changed_names = FinishCheck::short_turn(true, 10, false).with_wording("changed_names");
        assert_eq!(changed_names.message(), SHORT_TURN_CHANGED_NAMES_TEXT, "no new source file: the changed names text");
        assert!(SHORT_TURN_CHANGED_NAMES_TEXT.starts_with(SHORT_TURN_CHANGED_ONLY_TEXT), "the changed only text, then one sentence");
        changed_names.note_code_created();
        assert_eq!(changed_names.message(), SHORT_TURN_NEAREST_TEXT, "a new source file: the nearest text, byte for byte");
        changed_names.start_turn("next");
        assert_eq!(changed_names.message(), SHORT_TURN_CHANGED_NAMES_TEXT, "a new turn forgets it");
        let mut listed = FinishCheck::short_turn(true, 10, false).with_wording("changed_listed");
        assert_eq!(listed.message(), SHORT_TURN_CHANGED_ONLY_TEXT, "no test names added: the changed only text exactly");
        listed.note_test_names(&["test_low_stock_includes".into(), "test_summarize_reports".into()]);
        listed.note_test_names(&["test_low_stock_includes".into()]);
        assert_eq!(listed.message(), format!("{SHORT_TURN_CHANGED_ONLY_TEXT} You added these test names in this turn: test_low_stock_includes, test_summarize_reports. Compare each one with the name the request spells out for it."));
        listed.note_code_created();
        assert_eq!(listed.message(), SHORT_TURN_NEAREST_TEXT, "a new source file: the nearest text, byte for byte");
        listed.start_turn("next");
        assert_eq!(listed.message(), SHORT_TURN_CHANGED_ONLY_TEXT, "a new turn forgets the names");
        assert!(!check.should_ask(), "once per turn");
        check.start_turn("Fix the bug in a.js");
        for _ in 0..4 {
            check.count_request();
        }
        check.before_command(&dir);
        std::fs::write(dir.join("d.txt"), "yy").unwrap();
        check.after_command(&dir);
        assert!(!check.should_ask(), "a turn longer than three model calls is not checked");
        let mut code = FinishCheck::short_turn(true, 3, true);
        code.start_turn("Write config.json");
        code.before_command(&dir);
        std::fs::write(dir.join("config.json"), "{}").unwrap();
        code.after_command(&dir);
        assert!(!code.should_ask(), "a turn that changed no source code file is not checked");
        code.note_code_change();
        assert!(code.should_ask(), "a turn that changed one is");
        assert!(is_code_path("src/merge.mjs") && is_code_path("logsum.PY") && !is_code_path("config/region.json") && !is_code_path("Makefile"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn ignores_changes_inside_git_and_node_modules() {
        let dir = scratch("skip");
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        let before = tree_fingerprint(&dir);
        std::fs::write(dir.join(".git").join("index"), "x").unwrap();
        assert_eq!(before, tree_fingerprint(&dir));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
