//! The values the anonymous usage statistics are built from: how Umbra was started, the fixed
//! lists of feature categories and error kinds, the counted uses, and the breadcrumb that names the
//! last feature after a crash. Nothing here holds content: no prompt, path, file name or message.

use std::collections::BTreeMap;

/// How Umbra was started, sent as `launch` on `app_open`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Launch {
    /// A person is at a terminal: the terminal view, or a subcommand typed at a prompt.
    Interactive,
    /// No person at a terminal: `-t` with `--yolo`, `umbra acp` under an editor, or a script.
    Headless,
}

impl Launch {
    /// The value sent as `launch`.
    pub fn name(self) -> &'static str {
        match self {
            Launch::Interactive => "interactive",
            Launch::Headless => "headless",
        }
    }
}

/// The group a feature belongs to, sent as `category`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Category {
    /// A subcommand such as `run` or `models`, or a slash command such as `/compact`.
    Command,
    /// A tool the agent called: `bash`, `edit`, `tool_search`, `recall`, `remember` or `mcp`.
    Tool,
    /// A model request, counted as `local` or `remote` by where the model server runs.
    ProviderKind,
}

impl Category {
    /// The value sent as `category`.
    pub fn name(self) -> &'static str {
        match self {
            Category::Command => "command",
            Category::Tool => "tool",
            Category::ProviderKind => "provider_kind",
        }
    }
}

/// Why a use failed, sent as `kind` on `feature_error`. Never the message text. Umbra uses the
/// contract's kinds that can happen in a terminal agent; `plugin_load` and `render` cannot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ErrorKind {
    Io,
    Timeout,
    InvalidInput,
    Network,
    Internal,
}

impl ErrorKind {
    /// Every kind, in the order the contract lists them. The contract test reads it.
    #[cfg_attr(not(test), allow(dead_code))]
    pub const ALL: [ErrorKind; 5] = [ErrorKind::Io, ErrorKind::Timeout, ErrorKind::InvalidInput, ErrorKind::Network, ErrorKind::Internal];

    /// The value sent as `kind`.
    pub fn name(self) -> &'static str {
        match self {
            ErrorKind::Io => "io",
            ErrorKind::Timeout => "timeout",
            ErrorKind::InvalidInput => "invalid_input",
            ErrorKind::Network => "network",
            ErrorKind::Internal => "internal",
        }
    }
}

/// The uses of one feature since the last send, and how many failed, by kind.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Counts {
    pub uses: i64,
    pub errors: i64,
    pub kinds: BTreeMap<ErrorKind, i64>,
}

/// Counted uses, keyed by category and feature name.
pub type Tally = BTreeMap<(Category, &'static str), Counts>;

/// The last feature that started, kept in `telemetry/breadcrumb.txt` so the next start after a
/// crash can name it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Breadcrumb {
    pub feature: String,
    pub category: String,
    pub panel: String,
}

impl Breadcrumb {
    /// The breadcrumb as the three lines of `breadcrumb.txt`: `name=value`.
    pub fn to_text(&self) -> String {
        format!("last_feature={}\nlast_category={}\nlast_panel={}\n", self.feature, self.category, self.panel)
    }

    /// Reads a breadcrumb from the text of `breadcrumb.txt`. Unknown lines are ignored.
    /// @param text - the file's text
    pub fn from_text(text: &str) -> Breadcrumb {
        let mut crumb = Breadcrumb::default();
        for line in text.lines() {
            let Some((key, value)) = line.split_once('=') else { continue };
            let value = value.trim().to_string();
            match key.trim() {
                "last_feature" => crumb.feature = value,
                "last_category" => crumb.category = value,
                "last_panel" => crumb.panel = value,
                _ => {}
            }
        }
        crumb
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_breadcrumb_reads_back_what_it_wrote() {
        let crumb = Breadcrumb { feature: "bash".into(), category: "tool".into(), panel: "interactive".into() };
        assert_eq!(Breadcrumb::from_text(&crumb.to_text()), crumb);
        assert_eq!(Breadcrumb::from_text("junk\nlast_feature=edit\n").feature, "edit");
    }
}
