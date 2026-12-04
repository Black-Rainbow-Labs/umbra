//! The anonymous usage statistics: every body the real binary posts is checked against this
//! repository's copy of telemetry contract v2 (`docs/telemetry-contract-v2.json`), a crash is
//! reported on the next start, a failed tool counts as an error, and telemetry that is off sends
//! nothing. The binary posts to a collector in the test, never to GA4.

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::Path;
use std::process::Output;
use std::sync::{Arc, Mutex};

use common::{replay_model, slash, text, umbra_command, Scratch};
use serde_json::{json, Value};

/// The request bodies a collector received.
type Bodies = Arc<Mutex<Vec<String>>>;

/// Starts a collector that answers every POST with 204 and keeps its body. Returns its address
/// and the bodies.
fn collector() -> (String, Bodies) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/mp/collect", listener.local_addr().unwrap());
    let bodies: Bodies = Arc::default();
    let kept = bodies.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut length = 0usize;
            let mut line = String::new();
            while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap_or(0);
                }
                line.clear();
            }
            let mut body = vec![0u8; length];
            let _ = reader.read_exact(&mut body);
            kept.lock().unwrap().push(String::from_utf8_lossy(&body).into_owned());
            let mut stream = stream;
            let _ = write!(stream, "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        }
    });
    (url, bodies)
}

/// Runs umbra with telemetry set by `switch`, posting to `url`, with `CI` and `UMBRA_EVAL` removed.
/// @param home - the fake home folder
/// @param args - the command line
/// @param switch - the value of `UMBRA_TELEMETRY`, or None to leave it unset
/// @param url - the collector
/// @param extra - more environment variables; an empty value removes the variable
fn run(home: &Path, args: &[&str], switch: Option<&str>, url: &str, extra: &[(&str, &str)]) -> Output {
    let mut command = umbra_command(home, args);
    command.env("UMBRA_TELEMETRY_URL", url).env_remove("CI").env_remove("UMBRA_EVAL").env_remove("UMBRA_TELEMETRY");
    for (key, value) in extra {
        if value.is_empty() {
            command.env_remove(key);
        } else {
            command.env(key, value);
        }
    }
    if let Some(switch) = switch {
        command.env("UMBRA_TELEMETRY", switch);
    }
    command.stdin(std::process::Stdio::null()).output().expect("umbra runs")
}

/// Every event in the bodies, in order.
/// @param bodies - the collector's bodies
fn events(bodies: &Bodies) -> Vec<Value> {
    bodies.lock().unwrap().iter().flat_map(|b| serde_json::from_str::<Value>(b).unwrap()["events"].as_array().unwrap().clone()).collect()
}

/// The events with a name.
/// @param all - every event
/// @param name - the event name
fn named<'a>(all: &'a [Value], name: &str) -> Vec<&'a Value> {
    all.iter().filter(|e| e["name"] == name).collect()
}

/// This repository's copy of the contract.
fn contract() -> Value {
    serde_json::from_str(&std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("docs/telemetry-contract-v2.json")).unwrap()).unwrap()
}

/// Checks one value against a contract parameter: an allowed value, an integer with its minimum.
/// @param event - the event name, for the message
/// @param key - the parameter name
/// @param value - the value sent
/// @param rule - the contract's rule for the parameter
fn check_value(event: &str, key: &str, value: &Value, rule: &Value) {
    if let Some(allowed) = rule["values"].as_array() {
        assert!(allowed.contains(value), "{event}.{key} = {value} is not one of {allowed:?}");
    }
    if rule["type"] == "integer" {
        let number = value.as_i64().unwrap_or_else(|| panic!("{event}.{key} = {value} is not an integer"));
        assert!(number >= rule["minimum"].as_i64().unwrap_or(i64::MIN), "{event}.{key} = {number} is under the minimum");
    }
}

/// Checks one event against the contract: a known event, the four common parameters with allowed
/// values, every required parameter present, no parameter the contract does not name, and `kind`
/// from the contract's fixed list.
/// @param contract - the contract
/// @param event - the event
fn check_event(contract: &Value, event: &Value) {
    let name = event["name"].as_str().unwrap();
    let spec = &contract["events"][name];
    assert!(spec.is_object(), "{name} is not an event of the contract");
    let params = event["params"].as_object().unwrap();
    for (key, rule) in contract["commonParameters"].as_object().unwrap() {
        let value = params.get(key).unwrap_or_else(|| panic!("{name} has no {key}"));
        check_value(name, key, value, rule);
    }
    let own = spec["parameters"].as_object().unwrap();
    for (key, rule) in own {
        match params.get(key) {
            Some(value) => check_value(name, key, value, rule),
            None => assert!(rule["required"] != true, "{name} has no {key}"),
        }
    }
    let existing: Vec<&str> = contract["existingFields"]["event"].as_array().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
    for key in params.keys() {
        let known = own.contains_key(key) || contract["commonParameters"].get(key).is_some() || existing.contains(&key.as_str()) || key == "debug_mode";
        assert!(known, "{name} sends {key}, which the contract does not name");
    }
}

/// Checks the parts of a body outside its events: the client id and the user properties.
/// @param contract - the contract
/// @param body - one request body
fn check_body(contract: &Value, body: &Value) {
    assert!(body["client_id"].as_str().is_some_and(|id| id.len() == 32), "client_id is not the stored random id: {body}");
    for property in contract["existingFields"]["userProperties"].as_array().unwrap() {
        assert!(body["user_properties"][property.as_str().unwrap()]["value"].is_string(), "user property {property} is missing");
    }
    assert!(body["events"].as_array().unwrap().len() <= 25);
}

/// A session that uses the bash tool, the edit tool with text that is not in the file, and a
/// command that runs past its timeout.
/// @param scratch - the test folder
fn failing_session(scratch: &Scratch) -> Vec<String> {
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("a.txt"), "one\n").unwrap();
    scratch.write("home/.umbra/config.toml", "edit_tool = true\nfinish_check = false\n[environment]\ntimeout = 1\n");
    let model = replay_model(scratch, "script.json", &json!([
        { "content": "", "tool_calls": [{ "name": "edit", "arguments": { "path": "a.txt", "old_text": "not there", "new_text": "x" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "sleep 20" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello" } }] },
        "Done."
    ]));
    vec!["-m".into(), model, "-y".into(), "--no-mcp".into(), "--exit-immediately".into(), "--cwd".into(), slash(&work), "-o".into(), slash(&scratch.path("run.traj.json")), "edit a file".into()]
}

#[test]
fn every_body_matches_the_contract() {
    let scratch = Scratch::new("telemetry-contract");
    let home = scratch.path("home");
    let (url, bodies) = collector();
    let args = failing_session(&scratch);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = run(&home, &args, Some("on"), &url, &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    std::fs::write(home.join(".umbra/telemetry/crash.txt"), "panic\n").unwrap();
    run(&home, &["skills"], Some("debug"), &url, &[]);
    let contract = contract();
    for body in bodies.lock().unwrap().iter() {
        check_body(&contract, &serde_json::from_str(body).unwrap());
    }
    let all = events(&bodies);
    for event in &all {
        check_event(&contract, event);
    }
    for name in ["app_open", "app_close", "feature", "feature_error", "app_crash"] {
        assert!(!named(&all, name).is_empty(), "no {name} event was sent");
    }
    let kinds: Vec<&Value> = contract["events"]["feature_error"]["parameters"]["kind"]["values"].as_array().unwrap().iter().collect();
    assert!(named(&all, "feature_error").iter().all(|e| kinds.contains(&&e["params"]["kind"])));
    assert!(named(&all, "app_open").iter().all(|e| e["params"]["launch"] == "headless" && e["params"]["install_age"] == "d0"));
    assert!(named(&all, "feature").iter().any(|e| e["params"]["category"] == "provider_kind" && e["params"]["feature"] == "local"));
    assert!(std::fs::read_to_string(home.join(".umbra/telemetry/sent.jsonl")).unwrap().contains("\"debug_mode\":1"));
}

#[test]
fn a_crash_is_reported_with_the_last_feature_on_the_next_start() {
    let scratch = Scratch::new("telemetry-crash");
    let home = scratch.path("home");
    let (url, bodies) = collector();
    let crashed = run(&home, &["skills"], Some("on"), &url, &[("UMBRA_TEST_CRASH", "1")]);
    assert_eq!(crashed.status.code(), Some(101), "{}", text(&crashed));
    assert!(home.join(".umbra/telemetry/crash.txt").exists(), "the panic left no crash mark");
    let output = run(&home, &["models"], Some("on"), &url, &[]);
    assert!(output.status.success(), "{}", text(&output));
    let all = events(&bodies);
    let crashes = named(&all, "app_crash");
    assert_eq!(crashes.len(), 1, "{all:?}");
    assert_eq!(crashes[0]["params"]["last_feature"], "skills");
    assert_eq!(crashes[0]["params"]["last_category"], "command");
    assert_eq!(crashes[0]["params"]["last_panel"], "headless");
    assert!(!home.join(".umbra/telemetry/crash.txt").exists(), "the crash mark was not removed");
}

#[test]
fn a_failed_tool_counts_an_error_and_a_feature_error() {
    let scratch = Scratch::new("telemetry-errors");
    let home = scratch.path("home");
    let (url, bodies) = collector();
    let args = failing_session(&scratch);
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = run(&home, &args, Some("on"), &url, &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let all = events(&bodies);
    let feature = |name: &str| named(&all, "feature").into_iter().find(|e| e["params"]["feature"] == name).cloned().unwrap_or_else(|| panic!("no feature {name}: {all:?}"));
    assert_eq!(feature("edit")["params"]["uses"], 1);
    assert_eq!(feature("edit")["params"]["errors"], 1);
    assert_eq!(feature("bash")["params"]["uses"], 2);
    assert_eq!(feature("bash")["params"]["errors"], 1);
    let errors: Vec<(String, String)> = named(&all, "feature_error").iter().map(|e| (e["params"]["feature"].as_str().unwrap().to_string(), e["params"]["kind"].as_str().unwrap().to_string())).collect();
    assert!(errors.contains(&("edit".into(), "invalid_input".into())), "{errors:?}");
    assert!(errors.contains(&("bash".into(), "timeout".into())), "{errors:?}");
    let sent = bodies.lock().unwrap().join("\n");
    assert!(!sent.contains("not there") && !sent.contains("a.txt") && !sent.contains("edit a file"), "a body holds content: {sent}");
}

#[test]
fn telemetry_that_is_off_sends_nothing() {
    let scratch = Scratch::new("telemetry-off");
    let (url, bodies) = collector();
    let off = scratch.path("off");
    run(&off, &["models"], Some("off"), &url, &[]);
    run(&scratch.path("ci"), &["models"], Some("on"), &url, &[("CI", "true")]);
    run(&scratch.path("eval"), &["models"], Some("on"), &url, &[("UMBRA_EVAL", "1")]);
    run(&scratch.path("cargo"), &["models"], None, &url, &[]);
    let config = scratch.path("config");
    scratch.write("config/.umbra/config.toml", "[telemetry]\nenabled = false\n");
    run(&config, &["models"], None, &url, &[("CARGO_MANIFEST_DIR", ""), ("CARGO", "")]);
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert!(bodies.lock().unwrap().is_empty(), "telemetry that is off posted {:?}", bodies.lock().unwrap());
    for home in [&off, &config] {
        assert!(!home.join(".umbra/telemetry").exists(), "telemetry that is off wrote files");
    }
}

#[test]
fn the_first_run_prints_one_notice_line() {
    let scratch = Scratch::new("telemetry-notice");
    let home = scratch.path("home");
    let (url, _bodies) = collector();
    let first = run(&home, &["models"], Some("on"), &url, &[]);
    let second = run(&home, &["models"], Some("on"), &url, &[]);
    let notice = "Umbra sends anonymous usage statistics";
    assert_eq!(String::from_utf8_lossy(&first.stderr).matches(notice).count(), 1, "{}", text(&first));
    assert!(!String::from_utf8_lossy(&second.stderr).contains(notice));
}
