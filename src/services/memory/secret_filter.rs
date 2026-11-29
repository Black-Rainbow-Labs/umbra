//! Removes keys and tokens from text before it is stored, so the memory store does not make a
//! secret easier to find than the session journal it was read from.

use std::sync::OnceLock;

use regex::Regex;

/// The text a removed secret is replaced with.
pub const REDACTED: &str = "[secret removed]";

/// The patterns of keys and tokens: provider API keys, GitHub and Slack tokens, AWS key ids,
/// JSON web tokens, private key blocks, and `name = value` pairs whose name says secret.
fn patterns() -> &'static [Regex] {
    static PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    PATTERNS.get_or_init(|| {
        [
            r"sk-(?:ant-)?[A-Za-z0-9_\-]{16,}",
            r"\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}",
            r"\bxox[abprs]-[A-Za-z0-9\-]{10,}",
            r"\bAKIA[0-9A-Z]{16}\b",
            r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}",
            r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----",
            r#"(?i)\b(?:api[_-]?key|secret|token|password|passwd|auth)\b["']?\s*[:=]\s*["']?[^\s"',;]{8,}"#,
        ]
        .iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    })
}

/// Returns the text with every secret replaced by `[secret removed]`.
/// @param text - the text to store
pub fn redact(text: &str) -> String {
    let mut out = text.to_string();
    for pattern in patterns() {
        if pattern.is_match(&out) {
            out = pattern.replace_all(&out, REDACTED).into_owned();
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_tokens_and_secret_assignments_are_removed_and_ordinary_text_is_kept() {
        let text = "use sk-ant-api03-abcdefghijklmnop1234 and ghp_abcdefghijklmnopqrstuvwxyz12 then API_KEY=hunter2hunter2 for port 8123";
        let out = redact(text);
        assert!(!out.contains("sk-ant-api03"));
        assert!(!out.contains("ghp_abc"));
        assert!(!out.contains("hunter2"));
        assert!(out.contains("port 8123"));
        assert_eq!(redact("money is integer cents"), "money is integer cents");
    }
}
