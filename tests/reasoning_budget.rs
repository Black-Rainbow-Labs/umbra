//! The reasoning budget setting (task-2766, E33): what an OpenAI compatible server receives.
//! A scripted server on a free port answers each chat request from a list and records the body.

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use common::{run_umbra, slash, text, Scratch};
use serde_json::{json, Value};

/// One streamed reply that runs a command.
/// @param command - the command
fn tool_reply(command: &str) -> String {
    let call = json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "call_1", "type": "function", "function": { "name": "bash", "arguments": json!({ "command": command }).to_string() } }] }, "finish_reason": "tool_calls" }], "usage": { "prompt_tokens": 10, "completion_tokens": 5 } });
    format!("data: {call}\n\ndata: [DONE]\n\n")
}

/// One streamed reply with final text.
/// @param words - the text
fn text_reply(words: &str) -> String {
    let chunk = json!({ "choices": [{ "delta": { "content": words }, "finish_reason": "stop" }], "usage": { "prompt_tokens": 10, "completion_tokens": 5 } });
    format!("data: {chunk}\n\ndata: [DONE]\n\n")
}

/// Reads one request and returns its first line and body.
/// @param stream - the connection
fn read_request(stream: &TcpStream) -> Option<(String, String)> {
    let mut reader = BufReader::new(stream);
    let mut first = String::new();
    reader.read_line(&mut first).ok()?;
    let mut length = 0;
    loop {
        let mut line = String::new();
        reader.read_line(&mut line).ok()?;
        if line.trim().is_empty() {
            break;
        }
        if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
            length = value.trim().parse().unwrap_or(0);
        }
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).ok()?;
    Some((first, String::from_utf8_lossy(&body).to_string()))
}

/// Serves the scripted replies in order, then final text, and records every chat body.
/// @param listener - the bound listener
/// @param replies - the streamed replies
/// @param bodies - where the chat bodies go
fn serve(listener: TcpListener, replies: Vec<String>, bodies: Arc<Mutex<Vec<Value>>>) {
    let mut next = 0;
    for stream in listener.incoming().flatten() {
        let Some((first, body)) = read_request(&stream) else { continue };
        let mut stream = stream;
        if !(first.starts_with("POST") && first.contains("/chat/completions")) {
            let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
            continue;
        }
        bodies.lock().unwrap().push(serde_json::from_str(&body).unwrap_or(Value::Null));
        let reply = replies.get(next).cloned().unwrap_or_else(|| text_reply("Done."));
        next += 1;
        let _ = stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{reply}").as_bytes());
    }
}

/// Runs one task against the scripted server with the given provider lines and returns the
/// output and the recorded chat bodies.
/// @param name - the test name
/// @param provider_lines - extra lines for the provider table
fn run_with(name: &str, provider_lines: &str) -> (std::process::Output, Vec<Value>) {
    let scratch = Scratch::new(name);
    std::fs::create_dir_all(scratch.path("work")).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let bodies = Arc::new(Mutex::new(Vec::new()));
    let recorded = bodies.clone();
    std::thread::spawn(move || serve(listener, vec![tool_reply("echo one"), tool_reply("echo two")], recorded));
    let config = scratch.write("fake.toml", &format!("[providers.fake]\nkind = \"openai\"\nbase_url = \"http://127.0.0.1:{port}/v1\"\nmax_retries = 0\ncontext_window = 100000\n{provider_lines}\n"));
    let work = slash(&scratch.path("work"));
    let output = run_umbra(&scratch.path("home"), &["-m", "fake/m", "-c", &slash(&config), "-y", "--no-mcp", "--exit-immediately", "--cwd", &work, "task"]);
    let list = bodies.lock().unwrap().clone();
    (output, list)
}

#[test]
fn agent_requests_carry_the_reasoning_budget() {
    let (output, bodies) = run_with("budget-on", "reasoning_budget = 8000");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(bodies.len(), 3, "two commands and the final reply");
    assert!(bodies.iter().all(|b| b["thinking_budget"] == 8000 && b["max_tokens"] == 16000), "{bodies:?}");
}

#[test]
fn no_budget_field_when_the_setting_is_unset() {
    let (output, bodies) = run_with("budget-off", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!bodies.is_empty());
    assert!(bodies.iter().all(|b| b.get("thinking_budget").is_none() && b.get("thinking_token_budget").is_none()), "{bodies:?}");
}

#[test]
fn the_budget_field_name_can_be_changed() {
    let (output, bodies) = run_with("budget-vllm", "reasoning_budget = 6000\nreasoning_budget_field = \"thinking_token_budget\"");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(bodies.iter().all(|b| b["thinking_token_budget"] == 6000 && b.get("thinking_budget").is_none()), "{bodies:?}");
}

#[test]
fn a_budget_above_max_tokens_fails_at_startup() {
    let (output, bodies) = run_with("budget-too-big", "reasoning_budget = 20000\nmax_tokens = 16000");
    assert_ne!(output.status.code(), Some(0));
    let all = text(&output);
    assert!(all.contains("reasoning_budget is 20000") && all.contains("max_tokens 16000"), "{all}");
    assert!(bodies.is_empty(), "no request is sent");
}

#[test]
fn the_budget_after_a_change_starts_once_a_file_changed() {
    let scratch = Scratch::new("budget-after-change");
    std::fs::create_dir_all(scratch.path("work")).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let bodies = Arc::new(Mutex::new(Vec::new()));
    let recorded = bodies.clone();
    std::thread::spawn(move || serve(listener, vec![tool_reply("echo one"), tool_reply("echo two > note.txt"), tool_reply("echo three")], recorded));
    let config = scratch.write("fake.toml", &format!("[providers.fake]\nkind = \"openai\"\nbase_url = \"http://127.0.0.1:{port}/v1\"\nmax_retries = 0\ncontext_window = 100000\nreasoning_budget = 8000\nreasoning_budget_after_change = 4000\n"));
    let work = slash(&scratch.path("work"));
    let output = run_umbra(&scratch.path("home"), &["-m", "fake/m", "-c", &slash(&config), "-y", "--no-mcp", "--exit-immediately", "--cwd", &work, "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let budgets: Vec<Value> = bodies.lock().unwrap().iter().map(|b| b["thinking_budget"].clone()).collect();
    assert_eq!(budgets, vec![json!(8000), json!(8000), json!(4000), json!(4000)], "the request after the command that wrote note.txt and every one after it");
}
