//! Runs the real binary against a scripted Anthropic Messages server on a local port and checks
//! the streamed replies: how Umbra joins the events into a reply, what it does with a broken
//! stream, and what it sends in the next request (thinking blocks, cache breakpoints, the betas
//! and `max_tokens`).

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use common::{run_umbra, slash, text, Scratch};
use serde_json::{json, Value};

/// One scripted answer of the fake server.
#[derive(Clone)]
enum Answer {
    /// A 200 event stream with these events. With `close_early` the connection closes after them
    /// with no `message_stop`.
    Stream { events: Vec<Value>, close_early: bool },
    /// A plain JSON reply with this status.
    Json(u16, Value),
    /// The connection is closed with no reply, as a server does to an idle kept alive connection.
    Drop,
}

/// One request the fake server received.
#[derive(Clone, Debug)]
struct Received {
    headers: Vec<(String, String)>,
    body: Value,
}

impl Received {
    /// Returns a header by name, ignoring letter case.
    /// @param name - the header name
    fn header(&self, name: &str) -> String {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.clone()).unwrap_or_default()
    }
}

/// Starts the fake server. Each request gets the next answer in order.
/// @param answers - the scripted answers
fn start_server(answers: Vec<Answer>) -> (String, Arc<Mutex<Vec<Received>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let received = Arc::new(Mutex::new(Vec::new()));
    let log = received.clone();
    std::thread::spawn(move || {
        let mut answers = answers.into_iter();
        for stream in listener.incoming().flatten() {
            let request = read_request(&stream);
            log.lock().unwrap().push(request);
            let answer = answers.next().unwrap_or(Answer::Json(500, json!({"type": "error", "error": {"type": "api_error", "message": "no more answers"}})));
            write_answer(stream, &answer);
        }
    });
    (url, received)
}

/// Reads one HTTP request: its headers and its JSON body.
/// @param stream - the connection
fn read_request(stream: &TcpStream) -> Received {
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut headers = Vec::new();
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    loop {
        line.clear();
        reader.read_line(&mut line).unwrap();
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            break;
        }
        if let Some((key, value)) = trimmed.split_once(':') {
            headers.push((key.trim().to_string(), value.trim().to_string()));
        }
    }
    let length: usize = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.parse().ok()).unwrap_or(0);
    let mut body = vec![0u8; length];
    reader.read_exact(&mut body).unwrap();
    Received { headers, body: serde_json::from_slice(&body).unwrap_or(Value::Null) }
}

/// Writes one scripted answer and closes the connection.
/// @param stream - the connection
/// @param answer - what to send
fn write_answer(mut stream: TcpStream, answer: &Answer) {
    match answer {
        Answer::Drop => {
            let _ = stream.shutdown(std::net::Shutdown::Both);
            return;
        }
        Answer::Json(status, body) => {
            let text = body.to_string();
            let _ = write!(stream, "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{text}", text.len());
        }
        Answer::Stream { events, close_early } => {
            let _ = write!(stream, "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n");
            for event in events {
                let _ = write!(stream, "event: {}\ndata: {}\n\n", event["type"].as_str().unwrap_or(""), event);
            }
            if !close_early {
                let _ = write!(stream, "event: message_stop\ndata: {{\"type\":\"message_stop\"}}\n\n");
            }
        }
    }
    let _ = stream.flush();
}

/// The events of a reply made of the given content blocks, each block's text or tool input sent
/// in pieces of at most 6 characters.
/// @param blocks - the content blocks as the API returns them without streaming
/// @param stop - the stop reason
fn reply_events(blocks: &[Value], stop: &str) -> Vec<Value> {
    let mut events = vec![json!({"type": "message_start", "message": {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-haiku-5-5", "content": [], "usage": {"input_tokens": 100, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0, "output_tokens": 1}}})];
    for (index, block) in blocks.iter().enumerate() {
        events.extend(block_events(index, block));
    }
    events.push(json!({"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": null}, "usage": {"output_tokens": 50}}));
    events
}

/// The start, delta and stop events of one content block.
/// @param index - the block's index
/// @param block - the whole block
fn block_events(index: usize, block: &Value) -> Vec<Value> {
    let pieces = |text: &str| text.chars().collect::<Vec<_>>().chunks(6).map(|c| c.iter().collect::<String>()).collect::<Vec<_>>();
    let mut events = Vec::new();
    match block["type"].as_str().unwrap() {
        "text" => {
            events.push(json!({"type": "content_block_start", "index": index, "content_block": {"type": "text", "text": ""}}));
            events.extend(pieces(block["text"].as_str().unwrap()).into_iter().map(|p| json!({"type": "content_block_delta", "index": index, "delta": {"type": "text_delta", "text": p}})));
        }
        "thinking" => {
            events.push(json!({"type": "content_block_start", "index": index, "content_block": {"type": "thinking", "thinking": "", "signature": ""}}));
            events.push(json!({"type": "content_block_delta", "index": index, "delta": {"type": "thinking_delta", "thinking": "", "estimated_tokens": 50}}));
            events.extend(pieces(block["thinking"].as_str().unwrap()).into_iter().map(|p| json!({"type": "content_block_delta", "index": index, "delta": {"type": "thinking_delta", "thinking": p}})));
            events.push(json!({"type": "content_block_delta", "index": index, "delta": {"type": "signature_delta", "signature": block["signature"]}}));
        }
        _ => {
            events.push(json!({"type": "content_block_start", "index": index, "content_block": {"type": "tool_use", "id": block["id"], "name": block["name"], "input": {}}}));
            events.extend(pieces(&block["input"].to_string()).into_iter().map(|p| json!({"type": "content_block_delta", "index": index, "delta": {"type": "input_json_delta", "partial_json": p}})));
        }
    }
    events.push(json!({"type": "content_block_stop", "index": index}));
    events
}

/// A complete streamed reply.
/// @param blocks - its content blocks
/// @param stop - the stop reason
fn reply(blocks: &[Value], stop: &str) -> Answer {
    Answer::Stream { events: reply_events(blocks, stop), close_early: false }
}

/// A reply that only says it is done.
fn done() -> Answer {
    reply(&[json!({"type": "text", "text": "Done."})], "end_turn")
}

/// A bash tool call block.
/// @param id - the call id
/// @param command - the command
fn bash(id: &str, command: &str) -> Value {
    json!({"type": "tool_use", "id": id, "name": "bash", "input": {"command": command}})
}

/// Writes the config for a provider at `url` and runs one task in `work`.
/// @param scratch - the test folder
/// @param url - the fake server
/// @param model - the model id
/// @param extra - more lines for the provider's table
fn run_task(scratch: &Scratch, url: &str, model: &str, extra: &str) -> std::process::Output {
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    scratch.write("home/.umbra/config.toml", &format!("model = \"anth/{model}\"\n[providers.anth]\nkind = \"anthropic\"\nbase_url = \"{url}\"\napi_key = \"test-key\"\n{extra}\n"));
    run_umbra(&scratch.path("home"), &["-y", "--no-mcp", "--cwd", &slash(&work), "-t", "say hi with a command"])
}

/// The blocks of the request's newest message.
/// @param request - a received request
fn last_message(request: &Received) -> Vec<Value> {
    request.body["messages"].as_array().unwrap().last().unwrap()["content"].as_array().unwrap().clone()
}

#[test]
fn a_streamed_reply_runs_its_tool_calls_and_the_next_request_replays_the_thinking() {
    let scratch = Scratch::new("anthropic-stream");
    let thinking = json!({"type": "thinking", "thinking": "I will run two commands.", "signature": "SIG-abc"});
    let first = reply(&[thinking.clone(), json!({"type": "text", "text": "Running two commands."}), bash("t1", "echo one > one.txt"), bash("t2", "echo two > two.txt")], "tool_use");
    let (url, received) = start_server(vec![first, done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(scratch.path("work/one.txt")).unwrap().trim(), "one");
    assert_eq!(std::fs::read_to_string(scratch.path("work/two.txt")).unwrap().trim(), "two");
    let requests = received.lock().unwrap().clone();
    assert_eq!(requests.len(), 2);
    let body = &requests[0].body;
    assert_eq!(body["stream"], true);
    assert_eq!(body["max_tokens"], 128000);
    assert!(body.get("cache_control").is_none(), "no top level cache_control");
    assert!(requests[0].header("anthropic-beta").contains("thinking-token-count-2026-05-13"));
    let bash_tool = body["tools"].as_array().unwrap().iter().find(|t| t["name"] == "bash").unwrap();
    assert!(bash_tool.get("strict").is_none(), "strict mode delays the first event, so it is not sent");
    assert!(bash_tool["description"].as_str().unwrap().contains("Each call is one step of your turn."), "a Claude model gets the description that says how a call relates to the turn");
    let replayed = &requests[1].body["messages"][1]["content"];
    assert_eq!(replayed[0], thinking, "the thinking block is sent back exactly as received");
    assert_eq!(replayed[2]["input"], json!({"command": "echo one > one.txt"}));
    let results = last_message(&requests[1]);
    assert_eq!(results.len(), 2);
    assert_eq!(results[1]["cache_control"]["type"], "ephemeral", "the newest message ends with a breakpoint");
}

#[test]
fn the_fixed_system_text_is_the_same_in_two_folders_and_ends_with_a_breakpoint() {
    let mut fixed = Vec::new();
    for name in ["anthropic-cache-a", "anthropic-cache-b"] {
        let scratch = Scratch::new(name);
        let (url, received) = start_server(vec![done()]);
        let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
        assert_eq!(output.status.code(), Some(0), "{}", text(&output));
        let system = received.lock().unwrap()[0].body["system"].clone();
        let blocks = system.as_array().unwrap();
        let marked = blocks.iter().position(|b| b.get("cache_control").is_some()).expect("a system breakpoint");
        assert!(blocks[marked + 1]["text"].as_str().unwrap().starts_with("<system_information>"));
        fixed.push(blocks[..=marked].to_vec());
    }
    assert_eq!(fixed[0], fixed[1]);
}

#[test]
fn an_error_event_or_a_cut_stream_is_retried_and_never_used() {
    let scratch = Scratch::new("anthropic-broken");
    let mut overloaded = reply_events(&[bash("t1", "echo bad > bad.txt")], "tool_use");
    overloaded.truncate(3);
    overloaded.push(json!({"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}));
    let cut = Answer::Stream { events: reply_events(&[bash("t1", "echo cut > cut.txt")], "tool_use"), close_early: true };
    let good = reply(&[bash("t1", "echo good > good.txt")], "tool_use");
    let (url, received) = start_server(vec![Answer::Stream { events: overloaded, close_early: true }, cut, good, done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!scratch.path("work/bad.txt").exists() && !scratch.path("work/cut.txt").exists());
    assert_eq!(std::fs::read_to_string(scratch.path("work/good.txt")).unwrap().trim(), "good");
    assert_eq!(received.lock().unwrap().len(), 4);
}

#[test]
fn a_reply_cut_at_max_tokens_in_a_tool_call_is_not_run() {
    let scratch = Scratch::new("anthropic-max-tokens");
    let mut events = reply_events(&[bash("t1", "echo cut > cut.txt")], "max_tokens");
    events.retain(|e| !(e["type"] == "content_block_delta" && e["delta"]["partial_json"].as_str().is_some_and(|p| p.ends_with('}'))));
    let (url, received) = start_server(vec![Answer::Stream { events, close_early: false }, reply(&[bash("t2", "echo short > short.txt")], "tool_use"), done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!scratch.path("work/cut.txt").exists(), "the cut call did not run");
    assert!(scratch.path("work/short.txt").exists());
    let second = received.lock().unwrap()[1].body.to_string();
    assert!(!second.contains("echo cut"), "the cut reply is not sent back: {second}");
}

#[test]
fn without_streaming_the_request_has_no_stream_field_and_asks_for_16000() {
    let scratch = Scratch::new("anthropic-whole");
    let whole = json!({"id": "m", "type": "message", "role": "assistant", "content": [{"type": "text", "text": "Hello."}], "stop_reason": "end_turn", "usage": {"input_tokens": 5, "output_tokens": 2}});
    let (url, received) = start_server(vec![Answer::Json(200, whole)]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "stream = false");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let request = received.lock().unwrap()[0].clone();
    assert!(request.body.get("stream").is_none());
    assert_eq!(request.body["max_tokens"], 16000);
    assert!(!request.header("anthropic-beta").contains("thinking-token-count"));
}

#[test]
fn max_tokens_is_16000_for_an_unknown_model_and_the_setting_when_set() {
    for (model, extra, expected) in [("claude-unknown-9", "", 16000), ("claude-haiku-5-5", "max_tokens = 4000", 4000)] {
        let scratch = Scratch::new("anthropic-limit");
        let (url, received) = start_server(vec![done()]);
        let output = run_task(&scratch, &url, model, extra);
        assert_eq!(output.status.code(), Some(0), "{}", text(&output));
        assert_eq!(received.lock().unwrap()[0].body["max_tokens"], expected, "{model}");
    }
}

#[test]
fn a_server_that_refuses_the_token_count_beta_is_asked_again_without_it() {
    let scratch = Scratch::new("anthropic-beta");
    let refusal = json!({"type": "error", "error": {"type": "invalid_request_error", "message": "Unexpected value(s) `thinking-token-count-2026-05-13` for the `anthropic-beta` header."}});
    let (url, received) = start_server(vec![Answer::Json(400, refusal), reply(&[bash("t1", "echo ok > ok.txt")], "tool_use"), done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = received.lock().unwrap().clone();
    assert_eq!(requests.len(), 3);
    assert!(requests[0].header("anthropic-beta").contains("thinking-token-count"));
    assert!(!requests[1].header("anthropic-beta").contains("thinking-token-count"));
    assert!(!requests[2].header("anthropic-beta").contains("thinking-token-count"), "left out for the rest of the session");
}

#[test]
fn a_run_with_no_terminal_tells_the_model_nobody_can_answer() {
    let scratch = Scratch::new("anthropic-unattended");
    let (url, received) = start_server(vec![done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let system = received.lock().unwrap()[0].body["system"].to_string();
    assert!(system.contains("nobody can answer a question in this run"), "{system}");
    assert!(!system.contains("ask one short question instead of guessing"));
    assert!(!system.contains("Keep your thinking short"), "a Claude model's thinking is set by effort, not by the prompt");
}

#[test]
fn a_connection_closed_with_no_reply_is_sent_again_at_once() {
    let scratch = Scratch::new("anthropic-drop");
    let (url, received) = start_server(vec![Answer::Drop, reply(&[bash("t1", "echo ok > ok.txt")], "tool_use"), done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(scratch.path("work/ok.txt").exists());
    assert_eq!(received.lock().unwrap().len(), 3);
    assert!(!text(&output).contains("retrying in"), "no retry delay: {}", text(&output));
}

#[test]
fn after_a_mask_pass_the_end_of_the_masked_part_has_a_breakpoint() {
    let scratch = Scratch::new("anthropic-mask-cache");
    let mut answers = Vec::new();
    for i in 0..10 {
        let mut events = reply_events(&[bash(&format!("t{i}"), "head -c 2000 < /dev/zero | tr '\0' a")], "tool_use");
        events[0]["message"]["usage"]["input_tokens"] = json!(800 + 700 * i);
        answers.push(Answer::Stream { events, close_early: false });
    }
    answers.push(done());
    let (url, received) = start_server(answers);
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    scratch.write("home/.umbra/config.toml", &format!("model = \"anth/claude-haiku-5-5\"\n[providers.anth]\nkind = \"anthropic\"\nbase_url = \"{url}\"\napi_key = \"test-key\"\n[compaction]\ncontext_window = 6000\n"));
    let output = run_umbra(&scratch.path("home"), &["-y", "--no-mcp", "--cwd", &slash(&work), "-t", "print some output"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = received.lock().unwrap().clone();
    let masked = |block: &Value| block["type"] == "tool_result" && block["content"].as_str().is_some_and(|c| c.starts_with("[Output removed"));
    let mut checked = 0;
    for request in &requests {
        let messages = request.body["messages"].as_array().unwrap();
        let marks = request.body.to_string().matches("cache_control").count();
        assert!(marks <= 4, "at most four breakpoints: {marks}");
        let Some(first_open) = messages.iter().position(|m| m["content"].as_array().unwrap().iter().any(|b| b["type"] == "tool_result" && !masked(b))) else { continue };
        if !messages[..first_open].iter().any(|m| m["content"].as_array().unwrap().iter().any(masked)) {
            continue;
        }
        let end = (0..first_open).rev().find(|&i| messages[i]["role"] == "user").unwrap();
        assert!(messages[end]["content"].as_array().unwrap().last().unwrap().get("cache_control").is_some(), "the masked part ends with a breakpoint");
        checked += 1;
    }
    assert!(checked > 0, "a mask pass ran: {}", text(&output));
}


#[test]
fn a_turn_that_wrote_code_gets_no_finish_check_message_from_claude_by_default() {
    let scratch = Scratch::new("anthropic-no-check");
    let (url, received) = start_server(vec![reply(&[bash("t1", "printf 'print(1)\n' > app.py")], "tool_use"), done(), done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(received.lock().unwrap().len(), 2, "the turn ends at the model's first final reply");
}


#[test]
fn a_command_that_moves_the_shell_says_where_it_is_now() {
    let scratch = Scratch::new("anthropic-cd-note");
    std::fs::create_dir_all(scratch.path("work/sub")).unwrap();
    let (url, received) = start_server(vec![reply(&[bash("t1", "cd sub")], "tool_use"), reply(&[bash("t2", "echo here")], "tool_use"), reply(&[bash("t3", "cd ..")], "tool_use"), done()]);
    let output = run_task(&scratch, &url, "claude-haiku-5-5", "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = received.lock().unwrap().clone();
    let result = |i: usize| last_message(&requests[i])[0]["content"].as_str().unwrap().to_string();
    assert!(result(1).contains("[The shell is now in ") && result(1).contains("sub, not the working directory."), "{}", result(1));
    assert!(!result(2).contains("The shell is"), "no note when the folder did not change: {}", result(2));
    assert!(result(3).contains("[The shell is back in the working directory"), "{}", result(3));
}
