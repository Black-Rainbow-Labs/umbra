//! The effort level: `--effort` and `/effort` reach the request body in the field the model's
//! maker reads. A scripted OpenAI compatible server on a free port answers each chat request with
//! final text and records the body.

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::{run_umbra, slash, text, Running, Scratch};
use serde_json::{json, Value};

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

/// One streamed reply that runs a command.
/// @param command - the command
fn tool_reply(command: &str) -> String {
    let call = json!({ "choices": [{ "delta": { "tool_calls": [{ "index": 0, "id": "call_1", "type": "function", "function": { "name": "bash", "arguments": json!({ "command": command }).to_string() } }] }, "finish_reason": "tool_calls" }], "usage": { "prompt_tokens": 10, "completion_tokens": 5 } });
    format!("data: {call}\n\ndata: [DONE]\n\n")
}

/// Answers the chat requests with the scripted replies in order, then with final text, and records
/// every body. Any other request is a 404.
/// @param listener - the bound listener
/// @param bodies - where the chat bodies go
/// @param replies - the first streamed replies
fn serve(listener: TcpListener, bodies: Arc<Mutex<Vec<Value>>>, replies: Vec<String>) {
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

/// A test folder with a scripted server and a config naming it as the provider `fake`.
struct Fake {
    scratch: Scratch,
    config: String,
    bodies: Arc<Mutex<Vec<Value>>>,
}

impl Fake {
    /// Starts the server and writes the config.
    /// @param name - the test name
    fn new(name: &str) -> Self {
        Fake::with_replies(name, Vec::new())
    }

    /// Starts the server with scripted first replies and writes the config.
    /// @param name - the test name
    /// @param replies - the first streamed replies
    fn with_replies(name: &str, replies: Vec<String>) -> Self {
        let scratch = Scratch::new(name);
        std::fs::create_dir_all(scratch.path("work")).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let bodies = Arc::new(Mutex::new(Vec::new()));
        let recorded = bodies.clone();
        std::thread::spawn(move || serve(listener, recorded, replies));
        let config = slash(&scratch.write("fake.toml", &format!("[providers.fake]\nkind = \"openai\"\nbase_url = \"http://127.0.0.1:{port}/v1\"\nmax_retries = 0\ncontext_window = 100000\n")));
        Fake { scratch, config, bodies }
    }

    /// The options every run gets, then the given ones.
    /// @param more - the model, the effort and the task
    fn args<'a>(&'a self, work: &'a str, more: &[&'a str]) -> Vec<&'a str> {
        let mut all = vec!["-c", self.config.as_str(), "-y", "--no-mcp", "--cwd", work];
        all.extend_from_slice(more);
        all
    }

    /// Runs one task to the end and returns the output and the recorded bodies.
    /// @param more - the model, the effort and the task
    fn run(&self, more: &[&str]) -> (std::process::Output, Vec<Value>) {
        let work = slash(&self.scratch.path("work"));
        let mut all = self.args(&work, more);
        all.insert(0, "--exit-immediately");
        let output = run_umbra(&self.scratch.path("home"), &all);
        (output, self.bodies.lock().unwrap().clone())
    }
}

#[test]
fn a_level_the_model_does_not_take_is_sent_as_the_nearest_below() {
    let fake = Fake::new("effort-gpt51");
    let (output, bodies) = fake.run(&["-m", "fake/gpt-5.1", "--effort", "xhigh", "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!bodies.is_empty());
    assert!(bodies.iter().all(|b| b["reasoning_effort"] == "high"), "{bodies:?}");
}

#[test]
fn a_local_qwen_gets_thinking_and_a_budget() {
    let fake = Fake::new("effort-qwen");
    let (output, bodies) = fake.run(&["-m", "fake/qwen3.6-27b", "--effort", "medium", "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let first = &bodies[0];
    assert_eq!(first["chat_template_kwargs"]["enable_thinking"], true, "{first}");
    assert_eq!(first["thinking_budget"], 8000, "{first}");
    assert!(first.get("reasoning_effort").is_none(), "{first}");
}

#[test]
fn no_effort_sends_nothing() {
    let fake = Fake::new("effort-none-set");
    let (output, bodies) = fake.run(&["-m", "fake/gpt-5.1", "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(bodies.iter().all(|b| b.get("reasoning_effort").is_none()), "{bodies:?}");
}

#[test]
fn an_unknown_level_is_refused_at_startup() {
    let fake = Fake::new("effort-unknown");
    let (output, bodies) = fake.run(&["-m", "fake/gpt-5.1", "--effort", "turbo", "task"]);
    assert_ne!(output.status.code(), Some(0));
    assert!(text(&output).contains("unknown effort 'turbo'"), "{}", text(&output));
    assert!(bodies.is_empty(), "no request is sent");
}

#[test]
fn effort_typed_at_the_prompt_reaches_the_next_request() {
    let fake = Fake::new("effort-typed");
    let work = slash(&fake.scratch.path("work"));
    let args = fake.args(&work, &["-m", "fake/gpt-5.1", "--effort", "high", "first task"]);
    let mut running = Running::start(&fake.scratch.path("home"), &args, &[("UMBRA_FORCE_INTERACTIVE", "1")]);
    let started = Instant::now();
    while fake.bodies.lock().unwrap().is_empty() && started.elapsed() < Duration::from_secs(60) {
        std::thread::sleep(Duration::from_millis(20));
    }
    running.type_line("/effort xhigh");
    running.type_line("/effort none");
    running.type_line("second task");
    let output = running.finish(Duration::from_secs(60));
    let all = text(&output);
    assert!(all.contains("gpt-5.1 does not take effort xhigh. It takes none, low, medium, high"), "{all}");
    assert!(all.contains("effort none from the next model call (reasoning_effort = none)"), "{all}");
    let bodies: Vec<Value> = fake.bodies.lock().unwrap().iter().filter(|b| b.get("tools").is_some()).cloned().collect();
    assert_eq!(bodies.len(), 2, "the two tasks: {bodies:?}");
    assert_eq!(bodies[0]["reasoning_effort"], "high");
    assert_eq!(bodies[1]["reasoning_effort"], "none");
    let title = fake.bodies.lock().unwrap().iter().find(|b| b.get("tools").is_none()).cloned().expect("the title request");
    assert!(title.get("reasoning_effort").is_none(), "the session title is asked for without the effort: {title}");
}

#[test]
fn a_model_switch_keeps_the_level_and_says_what_is_sent() {
    let fake = Fake::new("effort-switch");
    let work = slash(&fake.scratch.path("work"));
    let args = fake.args(&work, &["-m", "fake/gpt-5.2", "--effort", "xhigh", "first task"]);
    let mut running = Running::start(&fake.scratch.path("home"), &args, &[("UMBRA_FORCE_INTERACTIVE", "1")]);
    let started = Instant::now();
    while fake.bodies.lock().unwrap().is_empty() && started.elapsed() < Duration::from_secs(60) {
        std::thread::sleep(Duration::from_millis(20));
    }
    running.type_line("/model fake/gpt-5.1");
    running.type_line("second task");
    let output = running.finish(Duration::from_secs(60));
    let all = text(&output);
    assert!(all.contains("effort xhigh is high for fake/gpt-5.1"), "{all}");
    let bodies: Vec<Value> = fake.bodies.lock().unwrap().iter().filter(|b| b.get("tools").is_some()).cloned().collect();
    assert_eq!((bodies[0]["reasoning_effort"].clone(), bodies[1]["reasoning_effort"].clone()), (json!("xhigh"), json!("high")), "{bodies:?}");
}

#[test]
fn the_agent_sets_its_own_effort_with_umbra_session() {
    let command = "\"$UMBRA_BIN\" session effort low && \"$UMBRA_BIN\" session status";
    let fake = Fake::with_replies("effort-session", vec![tool_reply(command)]);
    let (output, bodies) = fake.run(&["-m", "fake/gpt-5.1", "--effort", "high", "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let agent: Vec<&Value> = bodies.iter().filter(|b| b.get("tools").is_some()).collect();
    assert_eq!(agent[0]["reasoning_effort"], "high", "{agent:?}");
    assert_eq!(agent[1]["reasoning_effort"], "low", "the request after the command: {agent:?}");
    let observation = agent[1]["messages"].as_array().unwrap().iter().find(|m| m["role"] == "tool").map(|m| m["content"].to_string()).unwrap_or_default();
    assert!(observation.contains("sent: the effort changes to low") && observation.contains("effort   high"), "status runs before the change applies: {observation}");
}
