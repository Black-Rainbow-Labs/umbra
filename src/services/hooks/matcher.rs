//! Matching a hook against an event: the tool name, the bash command text and the changed files.
//! Every matcher is compiled once when the session opens, so a bad pattern is reported then.

use regex::Regex;

use crate::models::hook::HookSpec;

/// A hook's matchers, compiled.
#[derive(Debug, Clone)]
pub struct CompiledMatcher {
    tool: Option<Regex>,
    command: Option<Regex>,
    paths: Vec<Regex>,
}

/// What an event offers to match on.
#[derive(Debug, Clone, Default)]
pub struct MatchSubject<'a> {
    /// `bash`, `edit` or `mcp__server__tool`; None for events without a tool.
    pub tool: Option<&'a str>,
    /// The bash command text.
    pub command: Option<&'a str>,
    /// The files changed, or about to change, relative to the project with forward slashes.
    pub paths: &'a [String],
    /// True for a bash call that has run and changed files. A `tool` matcher that matches `edit`
    /// also matches such a call, because in Umbra a command that writes a file is an edit too.
    pub command_wrote: bool,
}

impl CompiledMatcher {
    /// Compiles a hook's matchers, or says which pattern is not valid.
    /// @param spec - the hook
    pub fn compile(spec: &HookSpec) -> Result<Self, String> {
        let tool = spec.tool.as_deref().map(|glob| Regex::new(&tool_regex(glob)).map_err(|e| format!("tool pattern `{glob}`: {e}"))).transpose()?;
        let command = spec.command.as_deref().map(|re| Regex::new(re).map_err(|e| format!("command pattern `{re}`: {e}"))).transpose()?;
        let mut paths = Vec::new();
        for glob in &spec.paths {
            paths.push(Regex::new(&glob_regex(glob, true)).map_err(|e| format!("paths pattern `{glob}`: {e}"))?);
        }
        Ok(CompiledMatcher { tool, command, paths })
    }

    /// True when the event matches every matcher the hook has. A hook with no matcher matches
    /// every event of its kind. `tool` matches the tool name, and also `edit` when the call is a
    /// command that changed files. `command` only matches bash calls, and `paths` matches when any
    /// changed file matches any glob.
    /// @param subject - what the event offers
    pub fn matches(&self, subject: &MatchSubject) -> bool {
        if let Some(tool) = &self.tool {
            let named = subject.tool.is_some_and(|name| tool.is_match(name));
            if !named && !(subject.command_wrote && tool.is_match("edit")) {
                return false;
            }
        }
        if let Some(command) = &self.command {
            if subject.tool != Some("bash") || !subject.command.is_some_and(|text| command.is_match(text)) {
                return false;
            }
        }
        self.paths.is_empty() || subject.paths.iter().any(|path| self.paths.iter().any(|glob| glob.is_match(path)))
    }

    /// True when the hook has a `paths` matcher.
    pub fn has_paths(&self) -> bool {
        !self.paths.is_empty()
    }
}

/// The expression for a `tool` matcher: globs separated by `|` (the form Claude Code writes,
/// such as `Edit|Write`), compared without regard to case, so `Bash` matches `bash`.
/// @param pattern - the matcher text
fn tool_regex(pattern: &str) -> String {
    let parts: Vec<String> = pattern.split('|').map(|glob| glob_regex(glob.trim(), false)).map(|re| re.trim_start_matches('^').trim_end_matches('$').to_string()).collect();
    format!("(?i)^(?:{})$", parts.join("|"))
}

/// Turns a glob into an anchored regular expression. `*` matches within one path part, `**`
/// across parts, `?` one character, `{a,b}` either word, and `[...]` a set. A path glob with no
/// `/` matches the file name in any folder, as `.gitignore` does.
/// @param glob - the glob
/// @param path - true for a path glob, where `/` separates parts
pub fn glob_regex(glob: &str, path: bool) -> String {
    let glob = if path && !glob.contains('/') { format!("**/{glob}") } else { glob.to_string() };
    let chars: Vec<char> = glob.chars().collect();
    let mut out = String::from("^");
    let mut index = 0;
    while index < chars.len() {
        index = push_glob_char(&chars, index, path, &mut out);
    }
    out.push('$');
    out
}

/// Appends the regular expression for the glob character at `index` and returns the index of the
/// next character to read.
/// @param chars - the glob's characters
/// @param index - the position to read
/// @param path - true for a path glob
/// @param out - the expression so far
fn push_glob_char(chars: &[char], index: usize, path: bool, out: &mut String) -> usize {
    let star = if path { "[^/]*" } else { ".*" };
    match chars[index] {
        '*' if chars.get(index + 1) == Some(&'*') => {
            let slash = chars.get(index + 2) == Some(&'/');
            out.push_str(if slash { "(?:.*/)?" } else { ".*" });
            index + if slash { 3 } else { 2 }
        }
        '*' => {
            out.push_str(star);
            index + 1
        }
        '?' => {
            out.push_str(if path { "[^/]" } else { "." });
            index + 1
        }
        '{' => push_alternatives(chars, index, out),
        '[' => match chars[index..].iter().position(|&c| c == ']') {
            Some(end) => {
                let set: String = chars[index + 1..index + end].iter().collect();
                out.push('[');
                out.push_str(&set.replacen('!', "^", usize::from(set.starts_with('!'))));
                out.push(']');
                index + end + 1
            }
            None => {
                out.push_str("\\[");
                index + 1
            }
        },
        other => {
            out.push_str(&regex::escape(&other.to_string()));
            index + 1
        }
    }
}

/// Appends `(?:a|b)` for a `{a,b}` group and returns the index after it. A `{` with no closing
/// `}` is a plain character.
/// @param chars - the glob's characters
/// @param index - the position of the `{`
/// @param out - the expression so far
fn push_alternatives(chars: &[char], index: usize, out: &mut String) -> usize {
    let Some(end) = chars[index..].iter().position(|&c| c == '}') else {
        out.push_str("\\{");
        return index + 1;
    };
    let inner: String = chars[index + 1..index + end].iter().collect();
    let words: Vec<String> = inner.split(',').map(regex::escape).collect();
    out.push_str(&format!("(?:{})", words.join("|")));
    index + end + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    /// True when the path glob matches the path.
    /// @param glob - the glob
    /// @param text - the path
    fn path_match(glob: &str, text: &str) -> bool {
        Regex::new(&glob_regex(glob, true)).unwrap().is_match(text)
    }

    #[test]
    fn path_globs_match_like_gitignore_patterns() {
        assert!(path_match("**/*.py", "src/a.py"));
        assert!(path_match("**/*.py", "a.py"));
        assert!(path_match("*.py", "deep/down/a.py"), "a glob with no slash matches the name in any folder");
        assert!(!path_match("src/*.py", "src/sub/a.py"), "one star stays in one folder");
        assert!(path_match("src/**", "src/sub/a.py"));
        assert!(path_match("*.{ts,tsx}", "ui/App.tsx"));
        assert!(!path_match("*.py", "a.pyc"));
        assert!(path_match("file[0-9].txt", "file3.txt"));
    }

    #[test]
    fn tool_globs_match_the_whole_name() {
        let re = Regex::new(&glob_regex("mcp__fs__*", false)).unwrap();
        assert!(re.is_match("mcp__fs__write_file"));
        assert!(!re.is_match("bash"));
        assert!(Regex::new(&glob_regex("bash", false)).unwrap().is_match("bash"));
        assert!(!Regex::new(&glob_regex("bash", false)).unwrap().is_match("bashful"));
    }
}
