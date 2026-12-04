//! The plan guard: while a session is planning, it refuses the `edit` tool and bash commands that
//! write files, and after each command it reports files that changed anyway. It never restores a
//! file. Tests and builds are allowed, because the model needs them to plan a fix.
//!
//! Every refusal starts with `Refused while planning`, which the eval counts.

use std::path::Path;

use super::change_summary_service::{changes_since, take_snapshot, Snapshot};
use super::workspace_guard_service::{shell_words, without_heredoc_bodies, Word};
use crate::models::action::Observation;

/// The start of every refusal.
pub const REFUSAL_PREFIX: &str = "Refused while planning.";

/// Commands that change files whatever their arguments.
const WRITE_COMMANDS: &[&str] = &["rm", "rmdir", "mv", "cp", "mkdir", "touch", "truncate", "chmod", "chown", "ln", "install", "dd", "patch", "unlink", "shred", "rsync", "Remove-Item", "Set-Content", "Add-Content", "Out-File", "New-Item", "Copy-Item", "Move-Item", "Rename-Item", "del", "erase", "copy", "move", "ren", "md"];

/// `git` subcommands that change the tree, the index or the history.
const GIT_WRITES: &[&str] = &["add", "commit", "checkout", "switch", "reset", "restore", "rm", "mv", "merge", "rebase", "stash", "apply", "am", "cherry-pick", "revert", "clean", "pull", "init", "clone", "tag", "worktree", "submodule"];

/// Package managers and the subcommands of theirs that install or remove packages.
const PACKAGE_WRITES: &[(&str, &[&str])] = &[
    ("npm", &["install", "i", "add", "uninstall", "remove", "rm", "ci", "update", "link"]),
    ("pnpm", &["install", "i", "add", "remove", "rm", "update"]),
    ("yarn", &["add", "install", "remove", "upgrade"]),
    ("pip", &["install", "uninstall"]),
    ("pip3", &["install", "uninstall"]),
    ("cargo", &["add", "remove", "install", "fmt", "fix", "new", "init"]),
    ("go", &["get", "mod"]),
    ("gem", &["install", "uninstall"]),
];

/// Script text that opens a file for writing, in the languages a model uses from a shell.
const SCRIPT_WRITES: &[&str] = &["writeFileSync", "writeFile(", "appendFileSync", "createWriteStream", "rmSync", "unlinkSync", "renameSync", "mkdirSync", ".write_text(", ".write_bytes(", "shutil.", "os.remove(", "os.rename(", "os.unlink(", "File.write", "fs::write"];

/// The guard's refusal for the `edit` tool.
pub fn edit_refusal() -> Observation {
    Observation::failed("", format!("{REFUSAL_PREFIX} The edit tool changes a file, and no file may change until the plan is approved. Read what you need, and put this change in the plan."))
}

/// Returns the refusal for a bash command that writes files, or None when it may run.
/// @param command - the command text the model sent
pub fn bash_refusal(command: &str) -> Option<Observation> {
    let form = write_form(command)?;
    Some(Observation::failed("", format!("{REFUSAL_PREFIX} `{form}` changes files, and no file may change until the plan is approved. Reading files, searching and running tests or builds are allowed. Put this change in the plan.")))
}

/// Names the first part of a command that writes files: a redirection to a file, a command that
/// changes files, an in place edit, a `git` change, a package install or a script that opens a file
/// for writing. Heredoc bodies are text, so they are skipped.
/// @param command - the command text
pub fn write_form(command: &str) -> Option<String> {
    let text = without_heredoc_bodies(command);
    let words = shell_words(&text);
    redirection(&words).or_else(|| segments(&words).iter().find_map(|segment| segment_write(segment))).or_else(|| script_write(&text))
}

/// Returns `> file` when the words redirect output into a file. Redirections to `/dev/null`, to
/// `NUL` and to another descriptor (`2>&1`) change nothing.
/// @param words - the command's shell words
fn redirection(words: &[Word]) -> Option<String> {
    for (index, word) in words.iter().enumerate() {
        if !(word.operator && word.text == ">") {
            continue;
        }
        let Some(target) = words[index + 1..].iter().find(|w| !(w.operator && w.text == ">")) else { continue };
        if target.operator || matches!(target.text.as_str(), "/dev/null" | "NUL" | "nul" | "$null") {
            continue;
        }
        return Some(format!("> {}", target.text));
    }
    None
}

/// Splits the words into simple commands at `;`, `|`, `&`, `(`, `)` and the backquote, and after
/// `find -exec`, so each segment starts with the command it runs.
/// @param words - the command's shell words
fn segments(words: &[Word]) -> Vec<Vec<&Word>> {
    let mut out: Vec<Vec<&Word>> = vec![Vec::new()];
    for word in words {
        let splits = (word.operator && ";|&()`".contains(word.text.as_str())) || matches!(word.text.as_str(), "-exec" | "-execdir" | "xargs" | "sudo" | "env" | "time" | "nohup");
        if splits {
            out.push(Vec::new());
        } else if let Some(last) = out.last_mut() {
            last.push(word);
        }
    }
    out.into_iter().map(|segment| segment.into_iter().skip_while(|w| is_assignment(&w.text)).collect()).filter(|s: &Vec<&Word>| !s.is_empty()).collect()
}

/// True for a leading `NAME=value` word, which sets a variable for the command after it.
/// @param text - the word
fn is_assignment(text: &str) -> bool {
    text.split_once('=').is_some_and(|(name, _)| !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
}

/// Names the write a simple command makes, or None.
/// @param segment - the words of one simple command, the command first
fn segment_write(segment: &[&Word]) -> Option<String> {
    let name = command_name(&segment[0].text);
    let args: Vec<&str> = segment[1..].iter().map(|w| w.text.as_str()).collect();
    let shown = || segment.iter().take(3).map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
    if WRITE_COMMANDS.contains(&name.as_str()) || (name == "tee" && args.iter().any(|a| !a.starts_with('-'))) {
        return Some(shown());
    }
    if (name == "sed" || name == "perl") && args.iter().any(|a| a.starts_with("-i") || a.starts_with("--in-place") || (name == "perl" && a.starts_with("-p") && a.contains('i'))) {
        return Some(shown());
    }
    if name == "find" && args.contains(&"-delete") {
        return Some("find -delete".into());
    }
    if args.iter().any(|a| matches!(*a, "--write" | "--fix")) {
        return Some(shown());
    }
    git_write(&name, &args).or_else(|| package_write(&name, &args))
}

/// The file name of a command without its folder or `.exe`.
/// @param text - the command word
fn command_name(text: &str) -> String {
    let base = text.rsplit(['/', '\\']).next().unwrap_or(text);
    base.strip_suffix(".exe").unwrap_or(base).to_string()
}

/// Names a `git` command that changes the tree, the index or the history. `git branch` changes
/// them only with a delete, move or copy flag.
/// @param name - the command name
/// @param args - its arguments
fn git_write(name: &str, args: &[&str]) -> Option<String> {
    if name != "git" {
        return None;
    }
    // `-C <dir>` and `-c <name=value>` take a value, which is not the subcommand.
    let mut rest = args.iter();
    let mut sub = None;
    while let Some(arg) = rest.next() {
        if matches!(*arg, "-C" | "-c" | "--git-dir" | "--work-tree") {
            rest.next();
        } else if !arg.starts_with('-') {
            sub = Some(arg);
            break;
        }
    }
    let sub = sub?;
    let branch_change = *sub == "branch" && args.iter().any(|a| matches!(*a, "-d" | "-D" | "-m" | "-M" | "-c" | "-C" | "--delete" | "--move" | "--copy"));
    (GIT_WRITES.contains(sub) || branch_change).then(|| format!("git {sub}"))
}

/// Names a package manager command that installs or removes packages.
/// @param name - the command name
/// @param args - its arguments
fn package_write(name: &str, args: &[&str]) -> Option<String> {
    let (_, subs) = PACKAGE_WRITES.iter().find(|(tool, _)| *tool == name)?;
    let sub = args.iter().find(|a| !a.starts_with('-'))?;
    subs.contains(sub).then(|| format!("{name} {sub}"))
}

/// Names script text that writes a file, such as `fs.writeFileSync` in `node -e`, or Python's
/// `open(path, "w")`.
/// @param text - the command text without heredoc bodies
fn script_write(text: &str) -> Option<String> {
    if let Some(found) = SCRIPT_WRITES.iter().find(|pattern| text.contains(*pattern)) {
        return Some(found.trim_end_matches('(').to_string());
    }
    let python_open = regex::Regex::new(r#"open\([^)]*,\s*['"](?:w|a|x|r\+|wb|ab)['"]"#).ok()?;
    python_open.is_match(text).then(|| "open(..., \"w\")".to_string())
}

/// Takes the snapshot the changed files check compares with, or None for a folder too large to
/// list.
/// @param cwd - the working directory
pub fn snapshot(cwd: &Path) -> Option<Snapshot> {
    take_snapshot(cwd)
}

/// Compares the working directory with the snapshot, replaces the snapshot with the new one, and
/// returns the files that changed.
/// @param cwd - the working directory
/// @param snapshot - the snapshot from before the command; None turns the check off
pub fn changed_since(cwd: &Path, snapshot: &mut Option<Snapshot>) -> Vec<String> {
    let Some(old) = snapshot.as_ref() else { return Vec::new() };
    match changes_since(cwd, old) {
        Some((new, entries)) => {
            *snapshot = Some(new);
            entries
        }
        None => {
            *snapshot = None;
            Vec::new()
        }
    }
}

/// The note added to a command's output when it changed files while planning.
/// @param changed - the changed file entries
pub fn changed_note(changed: &[String]) -> String {
    format!("\n[Plan mode: this command changed files while planning: {}. No file may change until the plan is approved. Umbra did not restore them. Say in the plan what changed.]", changed.join("; "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_forms_are_found() {
        for command in ["echo hi > out.txt", "cat a >> b", "rm -rf build", "mv a b", "sed -i 's/a/b/' f", "git commit -m x", "git -C repo add .", "npm install left-pad", "pip install x", "tee log.txt", "find . -name '*.tmp' -delete", "cd src && touch x", "node -e \"require('fs').writeFileSync('a','b')\"", "python -c \"open('a', 'w').write('x')\"", "FOO=1 cp a b", "ls | xargs rm", "npx prettier --write src", "cargo fmt", "git branch -D old"] {
            assert!(write_form(command).is_some(), "{command}");
        }
    }

    #[test]
    fn read_forms_pass() {
        for command in ["cat src/main.rs", "rg -n foo src", "ls -la 2>/dev/null", "cargo test 2>&1 | tail -20", "npm test", "python -m pytest -q", "git status", "git diff HEAD~1", "git log --oneline -5", "git branch -a", "sed -n 1,40p f", "grep -w foo f", "find . -name '*.rs'", "node -e \"console.log(1)\"", "cat <<'EOF' | wc -l\nrm -rf x\nEOF", "python -c \"print(open('a').read())\"", "wc -w README.md"] {
            assert_eq!(write_form(command), None, "{command}");
        }
    }

    #[test]
    fn refusals_start_with_the_prefix() {
        assert!(bash_refusal("rm x").unwrap().exception_info.starts_with(REFUSAL_PREFIX));
        assert!(edit_refusal().exception_info.starts_with(REFUSAL_PREFIX));
    }
}
