//! Hooks: commands the person configures that Umbra runs at fixed points of the agent loop. These
//! tests run the real binary against scripted model replies with small Node hook programs, and
//! check what the hooks received, what the model was sent and how the session ended.

mod common;

use std::path::Path;

use common::{recorded_requests, run_umbra_with, slash, text, Scratch};
use serde_json::{json, Value};

/// Writes a replay script and returns the `-m` value for it.
/// @param scratch - the test folder
/// @param replies - the scripted replies
fn script(scratch: &Scratch, replies: Value) -> String {
    let path = scratch.write("script.json", &replies.to_string());
    format!("replay/{}", slash(&path))
}

/// The replies of the session the recorded request tests replay: a command, an edit, and a reply
/// that ends the turn.
fn request_test_replies() -> Value {
    json!([
        { "content": "Looking first.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo one > a.txt && cat a.txt" } }] },
        { "content": "Changing it.", "tool_calls": [{ "name": "edit", "arguments": { "path": "a.txt", "old_text": "one", "new_text": "two" } }] },
        "The file now says two."
    ])
}

/// Runs the recorded request session and returns every request the model was sent, with the
/// scratch folder's path replaced by `<ROOT>` so two runs in different folders compare equal.
/// @param name - the scratch folder name
/// @param config - the text of the person's config file, or empty for none
fn recorded_session(name: &str, config: &str) -> Vec<String> {
    let scratch = Scratch::new(name);
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let home = scratch.path("home");
    if !config.is_empty() {
        scratch.write("home/.umbra/config.toml", config);
    }
    let model = script(&scratch, request_test_replies());
    let record = scratch.path("requests.jsonl");
    let output = run_umbra_with(&home, &["-m", &model, "-y", "--no-mcp", "--no-skills", "--no-instructions", "--cwd", &slash(&work), "change a.txt"], &[("UMBRA_REPLAY_RECORD", &slash(&record))], "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    recorded_requests(&record).iter().map(|request| normalized(request, &scratch.root)).collect()
}

/// A request as JSON text with the scratch folder replaced by `<ROOT>`. The path appears with
/// backslashes escaped once or twice, so every run of backslashes becomes one `/` first; both
/// sides of a comparison are changed the same way.
/// @param request - one recorded request
/// @param root - the scratch folder
fn normalized(request: &Value, root: &Path) -> String {
    let slashed = regex::Regex::new(r"\\+").unwrap().replace_all(&request.to_string(), "/").to_string();
    let root_text = regex::Regex::new(r"/+").unwrap().replace_all(&slash(root), "/").to_string();
    slashed.replace(&root_text, "<ROOT>")
}

/// The file that holds the requests the build before hooks sent for `request_test_replies`.
fn golden_path() -> std::path::PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests").join("golden").join("hooks").join(format!("requests-{}.jsonl", std::env::consts::OS))
}

#[test]
fn a_session_with_no_hooks_sends_the_same_requests_as_before_hooks() {
    let requests = recorded_session("hooks-golden", "");
    let golden = golden_path();
    if std::env::var("UMBRA_UPDATE_GOLDEN").is_ok_and(|v| v == "1") || !golden.exists() {
        std::fs::create_dir_all(golden.parent().unwrap()).unwrap();
        std::fs::write(&golden, requests.join("\n") + "\n").unwrap();
        eprintln!("wrote {}", golden.display());
        return;
    }
    let expected: Vec<String> = std::fs::read_to_string(&golden).unwrap().lines().filter(|l| !l.is_empty()).map(String::from).collect();
    assert_eq!(requests.len(), expected.len(), "the number of requests changed");
    for (index, (sent, before)) in requests.iter().zip(&expected).enumerate() {
        assert_eq!(sent, before, "request {index} differs from the build before hooks");
    }
}
