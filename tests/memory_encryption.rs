//! The encrypted memory store: the key from the environment, what is refused, notes without saved
//! sessions, and the `umbra memory` commands a program uses. Every test runs the real binary and
//! the real database.

mod common;

use std::path::{Path, PathBuf};
use std::process::Output;

use common::{recorded_requests, replay_model, run_umbra_with, slash, text, Scratch};
use serde_json::{json, Value};

/// Notes only, keywords only, with a key required.
const CONFIG: &str = "[sessions]\nauto_title = false\nsave = false\n[memory]\nenabled = true\nrequire_key = true\nvectors = \"off\"\nmin_confidence = 0.01\nrecall_tool = true\nremember_tool = true\n";
/// A note no other file on the disk contains.
const CANARY: &str = "The canary bird is a plumbeous kingfisher.";

/// A private key for a test: one byte repeated, so no real key is in the repository.
/// @param byte - two hex digits
fn key(byte: &str) -> String {
    format!("ml-kem-1024-private:{}", byte.repeat(64))
}

/// The store file of a test's home.
/// @param s - the test's folders
fn store(s: &Scratch) -> PathBuf {
    s.path("home/.umbra/memory/memory.rdb")
}

/// Runs `umbra memory ...` with a key, or with no key for an empty one.
/// @param s - the test's folders
/// @param key - the key text
/// @param args - the subcommand and its arguments
/// @param input - what to write on stdin
fn memory(s: &Scratch, key: &str, args: &[&str], input: &str) -> Output {
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let cwd = slash(&work);
    let mut all = vec!["memory", "--cwd", cwd.as_str()];
    all.extend(args);
    // Blank values keep this machine's own embedding model out of the tests.
    let mut envs = vec![("INILLUCENT_MODEL_ROOTS", ""), ("INILLUCENT_MODELS", ""), ("INILLUCENT_ONNX_DIR", ""), ("ORT_DYLIB_PATH", "")];
    if !key.is_empty() {
        envs.push(("UMBRA_MEMORY_KEY", key));
    }
    run_umbra_with(&s.path("home"), &all, &envs, input)
}

/// The JSON a command printed on stdout.
/// @param output - the finished command
fn json_of(output: &Output) -> Value {
    assert_eq!(output.status.code(), Some(0), "{}", text(output));
    serde_json::from_slice(&output.stdout).unwrap_or_else(|_| panic!("not JSON: {}", text(output)))
}

/// Every file under a folder.
/// @param dir - the folder
fn all_files(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().flat_map(|e| if e.path().is_dir() { all_files(&e.path()) } else { vec![e.path()] }).collect()
}

/// The files under a folder whose bytes contain a word.
/// @param dir - the folder
/// @param word - the word
fn files_with(dir: &Path, word: &str) -> Vec<PathBuf> {
    all_files(dir).into_iter().filter(|p| std::fs::read(p).unwrap_or_default().windows(word.len()).any(|w| w.eq_ignore_ascii_case(word.as_bytes()))).collect()
}

/// A home with the config and one canary note saved with key `11`.
/// @param name - the test's name
fn with_canary(name: &str) -> Scratch {
    let s = Scratch::new(name);
    s.write("home/.umbra/config.toml", CONFIG);
    let saved = memory(&s, &key("11"), &["--json", "remember", "--global", "--kind", "fact", "-"], CANARY);
    assert_eq!(json_of(&saved), json!({ "id": 1 }));
    s
}

#[test]
fn a_store_made_with_a_private_key_is_encrypted_on_disk() {
    let s = with_canary("enc-on-disk");
    let bytes = std::fs::read(store(&s)).unwrap();
    assert_eq!(&bytes[..8], b"INLCRYPT");
    assert_eq!(bytes[8], 2, "the header version: {:?}", &bytes[..16]);
    assert!(files_with(&s.path("home"), "plumbeous").is_empty());
    let notes = json_of(&memory(&s, &key("11"), &["--json", "list", "--all"], ""));
    assert_eq!((&notes[0]["body"], &notes[0]["scope"]), (&json!(CANARY), &json!("global")), "{notes}");
}

#[test]
fn a_missing_or_different_key_is_refused_and_the_file_is_left_as_it_is() {
    let s = with_canary("enc-wrong-key");
    let before = std::fs::read(store(&s)).unwrap();
    for (key, why) in [(String::new(), "UMBRA_MEMORY_KEY"), (key("22"), "encrypted for a different ML-KEM-1024 key")] {
        for args in [&["list"][..], &["remember", "--kind", "fact", "another note"], &["delete", "1"]] {
            let output = memory(&s, &key, args, "");
            assert_ne!(output.status.code(), Some(0), "{args:?} ran: {}", text(&output));
            assert!(text(&output).contains(why), "{}", text(&output));
        }
        let status = json_of(&memory(&s, &key, &["status", "--json"], ""));
        assert_eq!((&status["available"], &status["exists"], &status["encrypted"]), (&json!(false), &json!(true), &json!(true)), "{status}");
    }
    assert_eq!(std::fs::read(store(&s)).unwrap(), before, "a refused open changed the store");
    s.write("home/.umbra/config.toml", &CONFIG.replace("require_key = true", "require_key = false"));
    let output = memory(&s, "", &["list"], "");
    assert!(output.status.code() != Some(0) && text(&output).contains("is encrypted and Umbra has no key for it"), "{}", text(&output));
    assert_eq!(std::fs::read(store(&s)).unwrap(), before);
}

#[test]
fn a_required_key_that_is_missing_or_unusable_creates_no_file() {
    let s = Scratch::new("enc-required");
    s.write("home/.umbra/config.toml", CONFIG);
    let public = format!("ml-kem-1024-public:{}", "11".repeat(1568));
    for bad in ["", " ", "ml-kem-1024-private:1234", public.as_str()] {
        let output = memory(&s, bad, &["remember", "--kind", "fact", CANARY], "");
        assert_ne!(output.status.code(), Some(0), "{bad:.30} was accepted: {}", text(&output));
        assert_eq!(json_of(&memory(&s, bad, &["status", "--json"], ""))["available"], false);
        assert!(!s.path("home/.umbra/memory").exists(), "{bad:.30} created the memory folder");
        assert!(bad.trim().is_empty() || !text(&output).contains(bad), "the error prints the key");
    }
    s.write("home/.umbra/config.toml", &CONFIG.replace("require_key = true", "require_key = false"));
    let output = memory(&s, " ", &["remember", "--kind", "fact", CANARY], "");
    assert_ne!(output.status.code(), Some(0), "an empty key made an unencrypted store: {}", text(&output));
    assert!(!s.path("home/.umbra/memory").exists());
}

#[test]
fn a_key_for_an_unencrypted_store_is_an_error_and_the_store_is_kept() {
    let s = Scratch::new("enc-plain-store");
    s.write("home/.umbra/config.toml", &CONFIG.replace("require_key = true", "require_key = false"));
    json_of(&memory(&s, "", &["--json", "remember", "--kind", "fact", CANARY], ""));
    let before = std::fs::read(store(&s)).unwrap();
    let output = memory(&s, &key("11"), &["list"], "");
    assert!(output.status.code() != Some(0) && text(&output).contains("is not encrypted"), "{}", text(&output));
    assert_eq!(std::fs::read(store(&s)).unwrap(), before);
}

#[test]
fn a_projects_config_cannot_turn_the_required_key_off() {
    let s = Scratch::new("enc-project");
    s.write("home/.umbra/config.toml", CONFIG);
    s.write("work/.umbra/config.toml", "[memory]\nrequire_key = false\nkey_env = \"OTHER\"\n");
    let output = memory(&s, "", &["remember", "--kind", "fact", CANARY], "");
    assert_ne!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!s.path("home/.umbra/memory").exists());
}

#[test]
fn a_note_saved_by_one_process_is_recalled_by_another_and_no_session_is_saved() {
    let s = Scratch::new("enc-two-processes");
    s.write("home/.umbra/config.toml", CONFIG);
    let call = |name: &str, arguments: Value| json!({ "content": "", "tool_calls": [{ "name": name, "arguments": arguments }] });
    let run = |name: &str, replies: Value, task: &str| {
        let work = s.path(name);
        std::fs::create_dir_all(&work).unwrap();
        let (model, record, cwd, key) = (replay_model(&s, &format!("{name}.json"), &replies), s.path(&format!("{name}.jsonl")), slash(&work), key("11"));
        let output = run_umbra_with(&s.path("home"), &["-y", "--no-mcp", "--no-skills", "--no-instructions", "-m", &model, "--cwd", &cwd, task], &[("UMBRA_MEMORY", "1"), ("UMBRA_REPLAY_RECORD", &slash(&record)), ("UMBRA_MEMORY_KEY", &key)], "");
        assert_eq!(output.status.code(), Some(0), "{}", text(&output));
        recorded_requests(&record)
    };
    run("one", json!([call("remember", json!({ "text": CANARY, "kind": "fact", "scope": "global" })), "Saved."]), "Keep the zanzibar errand in mind.");
    let requests = run("two", json!([call("recall", json!({ "query": "canary bird" })), "A kingfisher."]), "Which canary bird?");
    assert_eq!(requests.len(), 2, "a notes pass ran: {requests:?}");
    assert!(requests[0]["messages"].to_string().contains("plumbeous"), "the memory block has no note in another folder: {}", requests[0]["messages"]);
    let found = requests[1]["messages"].as_array().unwrap().last().unwrap().to_string();
    assert!(found.contains("plumbeous") && !found.contains("zanzibar"), "{found}");
    let stats = json_of(&memory(&s, &key("11"), &["stats", "--json"], ""));
    assert!(stats["counts"].as_object().unwrap().iter().filter(|(n, _)| n.contains("window") || n.as_str() == "sessions").all(|(_, v)| v == 0 || v == "0"), "{stats}");
    let left: Vec<PathBuf> = all_files(&s.path("home")).into_iter().filter(|p| slash(p).contains("/sessions/") || slash(p).contains("traj") || slash(p).contains("journal")).collect();
    assert!(left.is_empty(), "session files were written: {left:?}");
    assert!(files_with(&s.path("home"), "zanzibar").is_empty());
}

#[test]
fn unsaved_sessions_turn_memory_off_unless_a_config_file_turns_it_on() {
    let s = Scratch::new("enc-save-off");
    s.write("home/.umbra/config.toml", "[sessions]\nsave = false\n");
    let status = json_of(&memory(&s, "", &["status", "--json"], ""));
    assert_eq!((&status["enabled"], &status["exists"]), (&json!(false), &json!(false)), "{status}");
    s.write("home/.umbra/config.toml", "[sessions]\nsave = false\n[memory]\nenabled = true\n");
    let status = json_of(&memory(&s, "", &["status", "--json"], ""));
    assert_eq!((&status["enabled"], &status["notes_only"]), (&json!(true), &json!(true)), "{status}");
    assert!(!store(&s).exists(), "status created a store");
}

#[test]
fn delete_removes_the_notes_words_from_the_file_and_an_unknown_id_fails() {
    let s = Scratch::new("enc-delete");
    s.write("home/.umbra/config.toml", &CONFIG.replace("require_key = true", "require_key = false"));
    json_of(&memory(&s, "", &["--json", "remember", "--kind", "fact", CANARY], ""));
    json_of(&memory(&s, "", &["--json", "remember", "--kind", "fact", "The build runs on Tuesdays."], ""));
    assert!(!files_with(&s.path("home"), "plumbeous").is_empty(), "the unencrypted store should hold the word before the delete");
    assert_eq!(json_of(&memory(&s, "", &["delete", "1", "--json"], "")), json!({ "deleted": 1 }));
    let notes = json_of(&memory(&s, "", &["list", "--all", "--json"], ""));
    assert_eq!(notes.as_array().unwrap().len(), 1, "{notes}");
    assert_eq!(files_with(&s.path("home"), "plumbeous"), Vec::<PathBuf>::new(), "the deleted note's words are still in a file");
    let again = memory(&s, "", &["delete", "1", "--json"], "");
    assert!(again.status.code() != Some(0) && text(&again).contains("there is no note 1"), "{}", text(&again));
}

#[test]
fn a_missing_embedding_model_leaves_keyword_search_and_status_says_so() {
    let s = Scratch::new("enc-no-model");
    let empty = slash(&s.path("no-models"));
    s.write("home/.umbra/config.toml", &CONFIG.replace("vectors = \"off\"", &format!("vectors = \"auto\"\nembedding_dir = \"{empty}\"")));
    let saved = memory(&s, &key("11"), &["--json", "remember", "--kind", "fact", CANARY], "");
    json_of(&saved);
    let status = json_of(&memory(&s, &key("11"), &["status", "--json"], ""));
    assert_eq!((&status["available"], &status["search"], &status["notes"]), (&json!(true), &json!("keywords"), &json!(1)), "{status}");
    assert!(status["search_reason"].as_str().unwrap().contains("embedding model"), "{status}");
    let found = memory(&s, &key("11"), &["search", "--min-confidence", "0", "canary"], "");
    assert!(text(&found).contains("plumbeous"), "{}", text(&found));
}
