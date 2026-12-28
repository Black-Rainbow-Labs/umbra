//! Drives `umbra acp` the way an editor does: starts the real binary, writes JSON-RPC lines on its
//! stdin and reads its stdout. Every stdout line must be a JSON-RPC message, which every test
//! checks by parsing each one. The model is the replay provider, so nothing needs a network.

mod common;

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::process::{Child, ChildStdin, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::{recorded_requests, replay_model, slash, umbra_command, Scratch};
use serde_json::{json, Value};

/// When `UMBRA_FAKE_MCP` is set, this test becomes a small MCP server with one tool, `echo`.
#[test]
fn fake_mcp_server() {
    if std::env::var("UMBRA_FAKE_MCP").is_err() {
        return;
    }
    let mut out = std::io::stdout();
    for line in std::io::stdin().lock().lines().map_while(|l| l.ok()) {
        let Ok(message) = serde_json::from_str::<Value>(&line) else { continue };
        let Some(id) = message.get("id").cloned() else { continue };
        let result = match message["method"].as_str().unwrap_or("") {
            "initialize" => json!({ "protocolVersion": "2025-06-18", "capabilities": { "tools": {} }, "serverInfo": { "name": "fake" } }),
            "tools/list" => json!({ "tools": [{ "name": "echo", "description": "Echo the text back", "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } } } }] }),
            "tools/call" => json!({ "content": [{ "type": "text", "text": echo(message["params"]["arguments"]["text"].as_str().unwrap_or("")) }] }),
            _ => json!({}),
        };
        writeln!(out, "{}", json!({ "jsonrpc": "2.0", "id": id, "result": result })).unwrap();
        out.flush().unwrap();
    }
    std::process::exit(0);
}

/// What the fake server's tool answers: the text, or for `env NAME` whether the server's own
/// environment has that variable.
/// @param text - the tool's argument
fn echo(text: &str) -> String {
    match text.strip_prefix("env ") {
        Some(name) => format!("{name} is {}", if std::env::var_os(name).is_some() { "set" } else { "absent" }),
        None => format!("echo: {text}"),
    }
}

/// A running `umbra acp` and what it has said so far.
struct Editor {
    child: Child,
    stdin: Option<ChildStdin>,
    lines: Receiver<String>,
    next_id: u64,
    /// Every notification received, in order.
    updates: Vec<Value>,
    /// Every request Umbra sent to the editor, in order.
    asked: Vec<Value>,
}

impl Editor {
    /// Starts `umbra acp` with a fake home folder.
    /// @param home - the fake home folder
    /// @param args - the arguments after `acp`
    /// @param envs - extra environment variables
    fn start(home: &Path, args: &[&str], envs: &[(&str, &str)]) -> Self {
        let mut all = vec!["acp"];
        all.extend_from_slice(args);
        let mut command = umbra_command(home, &all);
        let stderr = if std::env::var_os("UMBRA_ACP_TEST_STDERR").is_some() { Stdio::inherit() } else { Stdio::null() };
        command.envs(envs.iter().copied()).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(stderr);
        let mut child = command.spawn().expect("umbra runs");
        let stdout = child.stdout.take().unwrap();
        let (sender, lines) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(|l| l.ok()) {
                if sender.send(line).is_err() {
                    return;
                }
            }
        });
        Editor { stdin: child.stdin.take(), child, lines, next_id: 1, updates: Vec::new(), asked: Vec::new() }
    }

    /// Writes one message.
    /// @param message - the JSON-RPC message
    fn send(&mut self, message: &Value) {
        let stdin = self.stdin.as_mut().unwrap();
        writeln!(stdin, "{message}").unwrap();
        stdin.flush().unwrap();
    }

    /// Sends a request and returns its id.
    /// @param method - the method
    /// @param params - its parameters
    fn ask(&mut self, method: &str, params: Value) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }));
        id
    }

    /// Reads the next message, which must be JSON-RPC.
    /// @param limit - how long to wait
    fn read(&mut self, limit: Duration) -> Value {
        let line = self.lines.recv_timeout(limit).unwrap_or_else(|_| panic!("umbra sent nothing for {limit:?}. Updates so far: {:#?}", self.updates));
        let message: Value = serde_json::from_str(&line).unwrap_or_else(|_| panic!("stdout held a line that is not JSON: {line}"));
        assert_eq!(message["jsonrpc"], "2.0", "not JSON-RPC: {line}");
        message
    }

    /// Waits for the answer to request `id`, keeping the notifications and answering Umbra's own
    /// requests with `answer`.
    /// @param id - the request id
    /// @param answer - the result for each request Umbra sends
    fn answer_of(&mut self, id: u64, mut answer: impl FnMut(&Value) -> Value) -> Value {
        let deadline = Instant::now() + Duration::from_secs(60);
        loop {
            let message = self.read(deadline.saturating_duration_since(Instant::now()));
            if message["id"] == id && message.get("method").is_none() {
                return message;
            }
            match (message.get("method"), message.get("id")) {
                (Some(_), Some(their_id)) => {
                    let result = answer(&message);
                    let their_id = their_id.clone();
                    self.asked.push(message);
                    self.send(&json!({ "jsonrpc": "2.0", "id": their_id, "result": result }));
                }
                (Some(_), None) => self.updates.push(message),
                _ => panic!("an answer to nothing: {message}"),
            }
        }
    }

    /// Sends a request and waits for its answer, refusing every request Umbra sends.
    /// @param method - the method
    /// @param params - its parameters
    fn call(&mut self, method: &str, params: Value) -> Value {
        let id = self.ask(method, params);
        self.answer_of(id, |_| json!({ "outcome": { "outcome": "cancelled" } }))
    }

    /// `initialize` with the usual capabilities.
    fn initialize(&mut self) -> Value {
        self.call("initialize", json!({ "protocolVersion": 1, "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false }, "clientInfo": { "name": "test", "version": "1" } }))
    }

    /// Opens a session in a folder and returns its id.
    /// @param cwd - the working folder
    fn new_session(&mut self, cwd: &Path) -> String {
        let answer = self.call("session/new", json!({ "cwd": slash(cwd), "mcpServers": [] }));
        answer["result"]["sessionId"].as_str().unwrap_or_else(|| panic!("no session: {answer}")).to_string()
    }

    /// The `update` objects of the notifications so far, of one kind.
    /// @param kind - the `sessionUpdate` value
    fn updates_of(&self, kind: &str) -> Vec<Value> {
        self.updates.iter().map(|u| u["params"]["update"].clone()).filter(|u| u["sessionUpdate"] == kind).collect()
    }

    /// Closes stdin and waits for umbra to exit.
    fn finish(mut self) {
        self.stdin.take();
        let deadline = Instant::now() + Duration::from_secs(20);
        while Instant::now() < deadline {
            if let Some(status) = self.child.try_wait().unwrap() {
                assert!(status.success(), "umbra acp exited with {status}");
                while let Ok(line) = self.lines.recv_timeout(Duration::from_millis(200)) {
                    serde_json::from_str::<Value>(&line).unwrap_or_else(|_| panic!("stdout held a line that is not JSON: {line}"));
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = self.child.kill();
        panic!("umbra acp did not exit after stdin closed");
    }
}

/// A prompt with one text block.
/// @param session - the session id
/// @param text - the text
fn prompt(session: &str, text: &str) -> Value {
    json!({ "sessionId": session, "prompt": [{ "type": "text", "text": text }] })
}

/// A scripted reply that runs one command.
/// @param content - the reply text
/// @param command - the command
fn run(content: &str, command: &str) -> Value {
    json!({ "content": content, "tool_calls": [{ "name": "bash", "arguments": { "command": command } }] })
}

/// A scripted reply that submits the final answer.
/// @param answer - the final answer
fn submit(answer: &str) -> Value {
    run("", &format!("echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT && echo '{answer}'"))
}

#[test]
fn initialize_offers_sessions_images_and_sign_in_methods() {
    let s = Scratch::new("acp-init");
    let mut editor = Editor::start(&s.path("home"), &[], &[]);
    let early = editor.call("session/list", json!({}));
    assert_eq!(early["error"]["code"], -32600, "{early}");
    let answer = editor.call("initialize", json!({ "protocolVersion": 1, "clientCapabilities": { "auth": { "terminal": true } } }));
    let result = &answer["result"];
    assert_eq!(result["protocolVersion"], 1);
    assert_eq!(result["agentInfo"]["name"], "umbra");
    assert_eq!(result["agentCapabilities"]["loadSession"], true);
    assert_eq!(result["agentCapabilities"]["promptCapabilities"]["image"], true);
    assert!(result["agentCapabilities"]["sessionCapabilities"]["resume"].is_object());
    let methods = result["authMethods"].as_array().unwrap();
    assert_eq!(methods.len(), 2);
    assert_eq!(methods[0]["type"], "agent");
    assert_eq!(methods[1]["args"], json!(["--setup"]));
    let legacy = editor.call("initialize", json!({ "protocolVersion": 1, "clientCapabilities": { "_meta": { "terminal-auth": true } } }));
    let setup = &legacy["result"]["authMethods"][1];
    assert_eq!(setup["_meta"]["terminal-auth"]["args"], json!(["acp", "--setup"]), "{legacy}");
    let unknown = editor.call("session/fly", json!({}));
    assert_eq!(unknown["error"]["code"], -32601);
    let missing = editor.call("session/prompt", prompt("nope", "hi"));
    assert_eq!(missing["error"]["code"], -32002);
    editor.finish();
}

#[test]
fn a_session_without_a_model_asks_the_editor_to_sign_in() {
    let s = Scratch::new("acp-auth");
    let mut editor = Editor::start(&s.path("home"), &[], &[]);
    let answer = editor.initialize();
    assert_eq!(answer["result"]["authMethods"].as_array().unwrap().len(), 1);
    let new = editor.call("session/new", json!({ "cwd": slash(&s.root), "mcpServers": [] }));
    assert_eq!(new["error"]["code"], -32000, "{new}");
    let auth = editor.call("authenticate", json!({ "methodId": "umbra-config" }));
    assert_eq!(auth["error"]["code"], -32000, "{auth}");
    editor.finish();
}

#[test]
fn a_turn_in_yolo_mode_sends_messages_tool_calls_and_the_answer() {
    let s = Scratch::new("acp-turn");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    s.write("work/.claude/commands/review.md", "---\ndescription: Review the code\n---\nReview $ARGUMENTS");
    let model = replay_model(&s, "turn.json", &json!([run("I will write the file.", "printf hi > out.txt && cat out.txt"), submit("all done")]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[]);
    editor.initialize();
    let session = editor.new_session(&work);
    let answer = editor.call("session/prompt", prompt(&session, "write out.txt"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(std::fs::read_to_string(work.join("out.txt")).unwrap(), "hi");
    let messages: Vec<String> = editor.updates_of("agent_message_chunk").iter().map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect();
    assert_eq!(messages, vec!["I will write the file.", "all done"]);
    let calls = editor.updates_of("tool_call");
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0]["kind"], "execute");
    assert_eq!(calls[0]["title"], "printf hi > out.txt && cat out.txt");
    assert_eq!(calls[0]["rawInput"]["command"], "printf hi > out.txt && cat out.txt");
    let results = editor.updates_of("tool_call_update");
    let first: Vec<&Value> = results.iter().filter(|u| u["toolCallId"] == calls[0]["toolCallId"]).collect();
    assert_eq!(first[0]["status"], "in_progress");
    assert_eq!(first[1]["status"], "completed");
    assert_eq!(first[1]["rawOutput"]["output"], "hi");
    assert!(!editor.updates_of("usage_update").is_empty());
    assert_eq!(editor.updates_of("session_info_update")[0]["title"], "write out.txt");
    let commands = &editor.updates_of("available_commands_update")[0]["availableCommands"];
    assert!(commands.as_array().unwrap().iter().any(|c| c["name"] == "review" && c["description"] == "Review the code"), "{commands}");
    editor.finish();
}

#[test]
fn a_reply_without_a_command_ends_the_prompt_and_is_sent_once() {
    let s = Scratch::new("acp-reply");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let model = replay_model(&s, "reply.json", &json!(["Hi! What would you like to work on?", run("Listing.", "echo listed"), "One file."]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[]);
    editor.initialize();
    let session = editor.new_session(&work);
    assert_eq!(editor.call("session/prompt", prompt(&session, "Hello"))["result"]["stopReason"], "end_turn");
    assert_eq!(editor.call("session/prompt", prompt(&session, "list the files"))["result"]["stopReason"], "end_turn");
    let messages: Vec<String> = editor.updates_of("agent_message_chunk").iter().map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect();
    assert_eq!(messages, vec!["Hi! What would you like to work on?", "Listing.", "One file."]);
    assert_eq!(editor.updates_of("tool_call").len(), 1);
    editor.finish();
}

#[test]
fn confirm_mode_asks_before_each_command_and_remembers_always_allow() {
    let s = Scratch::new("acp-confirm");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let record = s.path("requests.jsonl");
    let model = replay_model(&s, "confirm.json", &json!([run("", "printf a > a.txt"), run("", "printf b > b.txt"), run("", "printf c > c.txt"), submit("ok")]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let session = editor.new_session(&work);
    let mut answers = vec!["reject", "allow-always", "allow"].into_iter();
    let id = editor.ask("session/prompt", prompt(&session, "write three files"));
    let answer = editor.answer_of(id, |request| {
        assert_eq!(request["method"], "session/request_permission");
        json!({ "outcome": { "outcome": "selected", "optionId": answers.next().expect("asked too often") } })
    });
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(editor.asked.len(), 3, "printf was always allowed after the second question, and echo was asked about");
    assert_eq!(editor.asked[0]["params"]["toolCall"]["title"], "printf a > a.txt");
    assert!(editor.asked[2]["params"]["toolCall"]["title"].as_str().unwrap().starts_with("echo COMPLETE_TASK"));
    assert!(editor.asked[0]["params"]["options"].as_array().unwrap().iter().any(|o| o["kind"] == "allow_always"));
    assert!(!work.join("a.txt").exists());
    assert!(work.join("b.txt").exists() && work.join("c.txt").exists());
    let requests = recorded_requests(&record);
    let second: &Value = &requests[1]["messages"];
    let last = second.as_array().unwrap().last().unwrap();
    assert!(last["content"].as_str().unwrap().contains("The user rejected your commands"), "{last}");
    editor.finish();
}

#[test]
fn cancel_stops_a_command_and_a_model_call_and_the_session_carries_on() {
    let s = Scratch::new("acp-cancel");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let model = replay_model(&s, "cancel.json", &json!([run("", "sleep 30"), { "content": "", "sleep_ms": 30000 }, submit("after")]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[]);
    editor.initialize();
    let session = editor.new_session(&work);
    let id = editor.ask("session/prompt", prompt(&session, "wait"));
    loop {
        let message = editor.read(Duration::from_secs(30));
        let update = &message["params"]["update"];
        let running = update["sessionUpdate"] == "tool_call_update" && update["status"] == "in_progress";
        editor.updates.push(message);
        if running {
            break;
        }
    }
    let started = Instant::now();
    editor.send(&json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } }));
    let answer = editor.answer_of(id, |_| json!({}));
    assert_eq!(answer["result"]["stopReason"], "cancelled", "{answer}");
    assert!(started.elapsed() < Duration::from_secs(10), "the command was not stopped: {:?}", started.elapsed());
    let failed = editor.updates_of("tool_call_update").into_iter().find(|u| u["status"] == "failed").expect("the command failed");
    assert!(failed["rawOutput"]["exception_info"].as_str().unwrap().contains("interrupted"), "{failed}");

    let id = editor.ask("session/prompt", prompt(&session, "think slowly"));
    std::thread::sleep(Duration::from_millis(500));
    let started = Instant::now();
    editor.send(&json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } }));
    let answer = editor.answer_of(id, |_| json!({}));
    assert_eq!(answer["result"]["stopReason"], "cancelled", "{answer}");
    assert!(started.elapsed() < Duration::from_secs(5));

    let answer = editor.call("session/prompt", prompt(&session, "now finish"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    editor.finish();
}

#[test]
fn closing_a_session_runs_its_notes_pass_to_the_end() {
    let s = Scratch::new("acp-close-notes");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    s.write("home/.umbra/config.toml", "[memory]\nenabled = true\nvectors = \"off\"\nextract = \"on_close\"\n");
    let note = "convention | project | Money is kept as integer cents in this repository. | money, cents";
    // The notes pass builds a provider of its own, which replays the script from its first reply,
    // so the one reply is the answer to the prompt and the reply to the notes call. The wait makes
    // the notes call check the session's cancel flag, which `session/close` sets.
    let model = replay_model(&s, "notes.json", &json!([{ "content": note, "sleep_ms": 300 }]));
    let record = slash(&s.path("record.jsonl"));
    let memory_on = [("UMBRA_MEMORY", "1"), ("UMBRA_REPLAY_RECORD", record.as_str())];
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &memory_on);
    editor.initialize();
    let session = editor.new_session(&work);
    let answer = editor.call("session/prompt", prompt(&session, "In this repository money is integer cents, always."));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    let closed = editor.call("session/close", json!({ "sessionId": session }));
    assert_eq!(closed["result"], json!({}));
    editor.finish();
    let stats = common::run_umbra_with(&s.path("home"), &["memory", "--cwd", &slash(&work), "stats"], &memory_on, "");
    let stats = String::from_utf8_lossy(&stats.stdout).to_string();
    assert!(stats.contains("extract_failures       0") && stats.contains("extract_notes          1"), "{stats}\n{:?}", recorded_requests(&s.path("record.jsonl")));
}

#[test]
fn a_session_continues_in_another_process_with_resume_and_load() {
    let s = Scratch::new("acp-resume");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let home = s.path("home");
    let record = s.path("requests.jsonl");
    let first = replay_model(&s, "first.json", &json!([run("Listing.", "echo listed"), submit("first answer")]));
    let mut editor = Editor::start(&home, &["-m", &first, "--yolo"], &[]);
    editor.initialize();
    let session = editor.new_session(&work);
    assert_eq!(editor.call("session/prompt", prompt(&session, "list the files"))["result"]["stopReason"], "end_turn");
    editor.finish();

    let second = replay_model(&s, "second.json", &json!([submit("second answer")]));
    let mut editor = Editor::start(&home, &["-m", &second, "--yolo"], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let resumed = editor.call("session/resume", json!({ "sessionId": session, "cwd": slash(&work), "mcpServers": [] }));
    assert!(resumed["result"]["modes"].is_object(), "{resumed}");
    assert!(editor.updates_of("user_message_chunk").is_empty(), "resume sends no history");
    assert_eq!(editor.call("session/prompt", prompt(&session, "and then?"))["result"]["stopReason"], "end_turn");
    let sent = &recorded_requests(&record)[0]["messages"];
    let texts: Vec<&str> = sent.as_array().unwrap().iter().filter_map(|m| m["content"].as_str()).collect();
    assert!(texts.iter().any(|t| t.contains("list the files")), "the old task reached the model");
    assert!(texts.iter().any(|t| t.contains("listed")), "the old output reached the model");
    assert_eq!(*texts.last().unwrap(), "and then?", "a follow up is the person's words as they typed them");
    let listed = editor.call("session/list", json!({ "cwd": slash(&work) }));
    let entry = listed["result"]["sessions"].as_array().unwrap().iter().find(|e| e["sessionId"] == session.as_str()).cloned().expect("listed");
    assert_eq!(entry["title"], "list the files");
    assert!(entry["updatedAt"].as_str().unwrap().ends_with('Z'));
    editor.finish();

    let mut editor = Editor::start(&home, &["-m", &second], &[]);
    editor.initialize();
    let loaded = editor.call("session/load", json!({ "sessionId": session, "cwd": slash(&work), "mcpServers": [] }));
    assert!(loaded["error"].is_null(), "{loaded}");
    let said: Vec<String> = editor.updates_of("user_message_chunk").iter().map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect();
    assert_eq!(said, vec!["list the files", "and then?"]);
    let answers: Vec<String> = editor.updates_of("agent_message_chunk").iter().map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect();
    assert_eq!(answers, vec!["Listing.", "first answer", "second answer"]);
    let done: Vec<Value> = editor.updates_of("tool_call_update").into_iter().filter(|u| u["status"] == "completed").collect();
    assert_eq!(done.len(), 3);
    assert_eq!(done[0]["rawOutput"]["output"], "listed\n");
    let missing = editor.call("session/load", json!({ "sessionId": "123", "cwd": slash(&work), "mcpServers": [] }));
    assert_eq!(missing["error"]["code"], -32002);
    editor.finish();
}

#[test]
fn the_editor_can_set_the_effort_level() {
    let s = Scratch::new("acp-effort");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let model = replay_model(&s, "effort.json", &json!(["Hello."]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[]);
    editor.initialize();
    let opened = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [] }));
    let session = opened["result"]["sessionId"].as_str().unwrap().to_string();
    let effort = &opened["result"]["configOptions"][2];
    assert_eq!((effort["id"].as_str(), effort["category"].as_str(), effort["currentValue"].as_str()), (Some("effort"), Some("thought_level"), Some("default")), "{effort}");
    assert_eq!(effort["options"][0]["value"], "default");
    let set = editor.call("session/set_config_option", json!({ "sessionId": session, "configId": "effort", "value": "high" }));
    assert_eq!(set["result"]["configOptions"][2]["currentValue"], "high", "{set}");
    let refused = editor.call("session/set_config_option", json!({ "sessionId": session, "configId": "effort", "value": "turbo" }));
    assert!(refused["error"]["message"].as_str().unwrap_or("").contains("unknown effort 'turbo'"), "{refused}");
    let answer = editor.call("session/prompt", prompt(&session, "hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "the session carries on: {answer}");
    editor.finish();
}

#[test]
fn images_mcp_servers_and_options_from_the_editor_reach_the_agent() {
    let s = Scratch::new("acp-extras");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let record = s.path("requests.jsonl");
    let tool = json!({ "content": "", "tool_calls": [{ "name": "mcp__fake__echo", "arguments": { "text": "hello" } }] });
    let model = replay_model(&s, "extras.json", &json!([tool, submit("one")]));
    let other = replay_model(&s, "other.json", &json!([submit("from the other model")]));
    let config = s.write("models.toml", &format!("models = [\"{other}\"]\n"));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "-c", &slash(&config)], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let exe = slash(&std::env::current_exe().unwrap());
    let server = json!({ "name": "fake", "command": exe, "args": ["fake_mcp_server", "--exact", "--nocapture", "--test-threads", "1"], "env": [{ "name": "UMBRA_FAKE_MCP", "value": "1" }] });
    let opened = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [server] }));
    let session = opened["result"]["sessionId"].as_str().unwrap().to_string();
    let options = &opened["result"]["configOptions"];
    assert_eq!(options[1]["category"], "model");
    assert_eq!(options[1]["options"].as_array().unwrap().len(), 2, "{options}");
    let yolo = editor.call("session/set_config_option", json!({ "sessionId": session, "configId": "mode", "value": "yolo" }));
    assert_eq!(yolo["result"]["configOptions"][0]["currentValue"], "yolo", "{yolo}");

    let mut bytes = Vec::new();
    image::DynamicImage::new_rgb8(40, 30).write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Png).unwrap();
    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let blocks = json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "look and echo" }, { "type": "image", "mimeType": "image/png", "data": data }] });
    let answer = editor.call("session/prompt", blocks);
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    let first = &recorded_requests(&record)[0];
    assert!(first["tools"].as_array().unwrap().iter().any(|t| t == "mcp__fake__echo"), "{first}");
    let user = &first["messages"][1];
    assert_eq!(user["images"][0]["width"], 40, "{user}");
    let call = editor.updates_of("tool_call").into_iter().find(|c| c["title"] == "fake.echo").expect("the MCP tool call");
    let done = editor.updates_of("tool_call_update").into_iter().find(|u| u["toolCallId"] == call["toolCallId"] && u["status"] == "completed").expect("it finished");
    assert!(done["rawOutput"]["output"].as_str().unwrap().contains("echo: hello"), "{done}");

    let switched = editor.call("session/set_config_option", json!({ "sessionId": session, "configId": "model", "value": other }));
    assert_eq!(switched["result"]["configOptions"][1]["currentValue"], other.as_str(), "{switched}");
    let answer = editor.call("session/prompt", prompt(&session, "again"));
    assert_eq!(answer["result"]["stopReason"], "end_turn");
    let last = editor.updates_of("agent_message_chunk").last().cloned().unwrap();
    assert_eq!(last["content"]["text"], "from the other model");
    let closed = editor.call("session/close", json!({ "sessionId": session }));
    assert_eq!(closed["result"], json!({}));
    editor.finish();
}

#[test]
fn plan_mode_plans_without_writing_asks_for_approval_and_then_does_the_work() {
    let s = Scratch::new("acp-plan");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let record = s.path("requests.jsonl");
    let model = replay_model(&s, "plan.json", &json!([run("", "printf x > a.txt"), "Plan A.", "Plan B: write a.txt", run("", "printf a > a.txt"), submit("ok")]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let session = editor.new_session(&work);
    let options = editor.call("session/set_config_option", json!({ "sessionId": session, "configId": "mode", "value": "plan" }));
    assert_eq!(options["result"]["configOptions"][0]["currentValue"], "plan", "{options}");
    let mut answers = vec!["reject", "approve"].into_iter();
    let mut ask = |request: &Value| {
        assert_eq!(request["params"]["toolCall"]["kind"], "switch_mode", "{request}");
        json!({ "outcome": { "outcome": "selected", "optionId": answers.next().expect("asked too often") } })
    };
    let id = editor.ask("session/prompt", prompt(&session, "write a.txt"));
    assert_eq!(editor.answer_of(id, &mut ask)["result"]["stopReason"], "end_turn");
    assert!(!work.join("a.txt").exists(), "the guard refused the write while planning");
    let id = editor.ask("session/prompt", prompt(&session, "say which file"));
    assert_eq!(editor.answer_of(id, &mut ask)["result"]["stopReason"], "end_turn");
    assert_eq!(std::fs::read_to_string(work.join("a.txt")).unwrap(), "a", "the work ran after approval");
    assert_eq!(editor.asked.len(), 2);
    assert_eq!(editor.updates_of("current_mode_update")[0]["currentModeId"], "yolo");
    let requests = recorded_requests(&record);
    let texts: Vec<String> = requests[2]["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "user").map(|m| m["content"].as_str().unwrap_or("").to_string()).collect();
    assert!(texts.iter().any(|t| t.starts_with("You are still planning")), "the second prompt revised the plan: {texts:?}");
    editor.finish();
}

/// One scripted HTTP answer of the streaming model server.
#[derive(Clone)]
struct Streamed {
    /// The body, piece by piece, with the wait before each one in milliseconds.
    pieces: Vec<(u64, String)>,
    /// `application/json` for a reply that is not streamed.
    content_type: &'static str,
    /// The HTTP status line after the version, such as `200 OK`.
    status: &'static str,
}

/// An event stream answer: each payload is sent as one `data:` line after `wait_ms`.
/// @param wait_ms - the wait before each payload
/// @param payloads - the payloads
fn events(wait_ms: u64, payloads: &[Value]) -> Streamed {
    Streamed { pieces: payloads.iter().map(|p| (wait_ms, format!("data: {p}\n\n"))).collect(), content_type: "text/event-stream", status: "200 OK" }
}

/// A Chat Completions chunk with one delta.
/// @param delta - the delta
fn chunk(delta: Value) -> Value {
    json!({ "choices": [{ "index": 0, "delta": delta, "finish_reason": null }] })
}

/// The last Chat Completions chunk.
/// @param reason - the finish reason
fn chunk_end(reason: &str) -> Value {
    json!({ "choices": [{ "index": 0, "delta": {}, "finish_reason": reason }], "usage": { "prompt_tokens": 5, "completion_tokens": 5 } })
}

/// Reads one HTTP request and returns its first line.
/// @param stream - the connection
fn read_http(stream: &TcpStream) -> Option<String> {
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
    reader.read_exact(&mut vec![0; length]).ok()?;
    Some(first)
}

/// Starts a model server that gives the scripted answers in order. Returns its address and the
/// list of times at which the client closed a connection before its answer was complete.
/// @param answers - the answers
fn streaming_server(answers: Vec<Streamed>) -> (String, Arc<Mutex<Vec<Instant>>>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let closed = Arc::new(Mutex::new(Vec::new()));
    let noted = closed.clone();
    std::thread::spawn(move || {
        let mut answers = answers.into_iter();
        for mut stream in listener.incoming().flatten() {
            let Some(first) = read_http(&stream) else { continue };
            if !first.starts_with("POST") {
                let _ = stream.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                continue;
            }
            let Some(answer) = answers.next() else { return };
            let _ = stream.set_nodelay(true);
            let _ = stream.write_all(format!("HTTP/1.1 {}\r\nContent-Type: {}\r\nConnection: close\r\n\r\n", answer.status, answer.content_type).as_bytes());
            for (wait, piece) in answer.pieces {
                std::thread::sleep(Duration::from_millis(wait));
                if stream.write_all(piece.as_bytes()).is_err() {
                    noted.lock().unwrap().push(Instant::now());
                    break;
                }
            }
        }
    });
    (url, closed)
}

/// Starts an editor on a provider that points at the streaming server, in yolo mode, and opens a
/// session. The session title request is off, so the server sees only the turn's requests.
/// @param s - the scratch folder
/// @param provider - the provider table's lines
fn streaming_editor(s: &Scratch, provider: &str) -> (Editor, String) {
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    s.write("home/.umbra/config.toml", &format!("[sessions]\nauto_title = false\n[providers.scripted]\nmax_retries = 2\n{provider}\n"));
    let mut editor = Editor::start(&s.path("home"), &["-m", "scripted/m", "--yolo"], &[]);
    editor.initialize();
    let session = editor.new_session(&work);
    (editor, session)
}

/// The texts of the updates of one kind.
/// @param editor - the editor
/// @param kind - `agent_message_chunk` or `agent_thought_chunk`
fn texts(editor: &Editor, kind: &str) -> Vec<String> {
    editor.updates_of(kind).iter().map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect()
}

#[test]
fn a_tool_call_is_sent_when_its_arguments_are_complete() {
    let s = Scratch::new("acp-early-call");
    let call = |index: u64, id: &str, text: &str| json!({ "tool_calls": [{ "index": index, "id": id, "function": { "name": "bash", "arguments": format!("{{\"command\":\"echo {text}\"}}") } }] });
    let mut first = events(5, &[chunk(call(0, "c1", "one")), chunk(call(1, "c2", "two")), chunk_end("tool_calls")]);
    first.pieces[1].0 = 1500;
    let second = events(5, &[chunk(json!({ "content": "Done." })), chunk_end("stop")]);
    let (url, _) = streaming_server(vec![first, second]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nbase_url = \"{url}/v1\""));
    let id = editor.ask("session/prompt", prompt(&session, "say one and two"));
    let mut seen = Vec::new();
    while seen.len() < 2 {
        let message = editor.read(Duration::from_secs(30));
        let update = &message["params"]["update"];
        if update["sessionUpdate"] == "tool_call" {
            seen.push((update["toolCallId"].as_str().unwrap().to_string(), Instant::now()));
        }
        assert_ne!(update["status"], "in_progress", "nothing runs before the reply is complete");
        editor.updates.push(message);
    }
    let answer = editor.answer_of(id, |_| json!({}));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!((seen[0].0.as_str(), seen[1].0.as_str()), ("c1", "c2"));
    assert!(seen[1].1 - seen[0].1 > Duration::from_millis(1000), "the first call came while the second was not written yet");
    assert_eq!(editor.updates_of("tool_call").len(), 2, "no call is sent twice");
    editor.finish();
}

#[test]
fn a_streamed_reply_is_sent_piece_by_piece_and_only_once() {
    let s = Scratch::new("acp-stream");
    let call = json!({ "tool_calls": [{ "index": 0, "id": "c1", "function": { "name": "bash", "arguments": "{\"command\":\"echo hi\"}" } }] });
    let first = events(5, &[chunk(json!({ "reasoning_content": "Let me" })), chunk(json!({ "reasoning_content": " look." })), chunk(json!({ "content": "\n\nI will" })), chunk(json!({ "content": " look.\n" })), chunk(call), chunk_end("tool_calls")]);
    let second = events(150, &[chunk(json!({ "content": "It" })), chunk(json!({ "content": " says" })), chunk(json!({ "content": " hi." })), chunk_end("stop")]);
    let (url, _) = streaming_server(vec![first, second]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nbase_url = \"{url}/v1\""));
    let id = editor.ask("session/prompt", prompt(&session, "what does it say?"));
    let mut first_piece = None;
    while first_piece.is_none() {
        let message = editor.read(Duration::from_secs(30));
        if message["params"]["update"]["content"]["text"] == "It" {
            first_piece = Some(Instant::now());
        }
        editor.updates.push(message);
    }
    let answer = editor.answer_of(id, |_| json!({}));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert!(first_piece.unwrap().elapsed() > Duration::from_millis(250), "the first piece came before the reply was complete");
    assert_eq!(texts(&editor, "agent_thought_chunk"), vec!["Let me", " look."]);
    assert_eq!(texts(&editor, "agent_message_chunk"), vec!["I will", " look.", "It", " says", " hi."]);
    assert_eq!(editor.updates_of("tool_call").len(), 1);
    editor.finish();
}

#[test]
fn an_anthropic_reply_is_sent_piece_by_piece() {
    let s = Scratch::new("acp-stream-anthropic");
    let answer = events(5, &[
        json!({ "type": "message_start", "message": { "id": "m1", "role": "assistant", "usage": { "input_tokens": 1 } } }),
        json!({ "type": "content_block_start", "index": 0, "content_block": { "type": "thinking", "thinking": "", "signature": "" } }),
        json!({ "type": "content_block_delta", "index": 0, "delta": { "type": "thinking_delta", "thinking": "Easy." } }),
        json!({ "type": "content_block_stop", "index": 0 }),
        json!({ "type": "content_block_start", "index": 1, "content_block": { "type": "text", "text": "" } }),
        json!({ "type": "content_block_delta", "index": 1, "delta": { "type": "text_delta", "text": "Hello" } }),
        json!({ "type": "content_block_delta", "index": 1, "delta": { "type": "text_delta", "text": " there." } }),
        json!({ "type": "content_block_stop", "index": 1 }),
        json!({ "type": "message_delta", "delta": { "stop_reason": "end_turn" }, "usage": { "output_tokens": 9 } }),
        json!({ "type": "message_stop" }),
    ]);
    let (url, _) = streaming_server(vec![answer]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"anthropic\"\nbase_url = \"{url}\"\nauth = \"api_key\"\napi_key = \"test\""));
    let answer = editor.call("session/prompt", prompt(&session, "hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(texts(&editor, "agent_thought_chunk"), vec!["Easy."]);
    assert_eq!(texts(&editor, "agent_message_chunk"), vec!["Hello", " there."]);
    editor.finish();
}

#[test]
fn a_provider_that_does_not_stream_sends_the_reply_as_one_chunk() {
    let s = Scratch::new("acp-no-stream");
    let whole = json!({ "choices": [{ "message": { "role": "assistant", "reasoning_content": "Hm.", "content": "All of it at once." }, "finish_reason": "stop" }] });
    let (url, _) = streaming_server(vec![Streamed { pieces: vec![(0, whole.to_string())], content_type: "application/json", status: "200 OK" }]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nstream = false\nbase_url = \"{url}/v1\""));
    let answer = editor.call("session/prompt", prompt(&session, "hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(texts(&editor, "agent_message_chunk"), vec!["All of it at once."]);
    assert!(texts(&editor, "agent_thought_chunk").is_empty());
    editor.finish();
}

#[test]
fn a_reply_answered_with_http_201_is_used_streamed_or_whole() {
    let s = Scratch::new("acp-created");
    let streamed = Streamed { status: "201 Created", ..events(5, &[chunk(json!({ "content": "Streamed." })), chunk_end("stop")]) };
    let (url, _) = streaming_server(vec![streamed]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nbase_url = \"{url}/v1\""));
    let answer = editor.call("session/prompt", prompt(&session, "hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(texts(&editor, "agent_message_chunk"), vec!["Streamed."]);
    editor.finish();

    let s = Scratch::new("acp-created-whole");
    let whole = json!({ "choices": [{ "message": { "role": "assistant", "content": "Whole." }, "finish_reason": "stop" }] });
    let (url, _) = streaming_server(vec![Streamed { pieces: vec![(0, whole.to_string())], content_type: "application/json", status: "201 Created" }]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nstream = false\nbase_url = \"{url}/v1\""));
    let answer = editor.call("session/prompt", prompt(&session, "hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(texts(&editor, "agent_message_chunk"), vec!["Whole."]);
    editor.finish();
}

/// Every file under a folder whose bytes contain a text.
/// @param dir - the folder
/// @param text - the text to look for
fn files_containing(dir: &std::path::Path, text: &str) -> Vec<std::path::PathBuf> {
    let mut found = vec![];
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.is_dir() {
            found.extend(files_containing(&path, text));
        } else if std::fs::read(&path).is_ok_and(|bytes| String::from_utf8_lossy(&bytes).contains(text)) {
            found.push(path);
        }
    }
    found
}

#[test]
fn a_session_that_is_not_saved_leaves_nothing_said_on_disk() {
    for save in [true, false] {
        let s = Scratch::new(if save { "acp-saved" } else { "acp-unsaved" });
        let work = s.path("work");
        std::fs::create_dir_all(&work).unwrap();
        let answers = ["First kingfisher.", "Second kingfisher."].map(|text| events(5, &[chunk(json!({ "content": text })), chunk_end("stop")])).to_vec();
        let (url, _) = streaming_server(answers);
        s.write("home/.umbra/config.toml", &format!("[sessions]\nauto_title = false\nsave = {save}\n[providers.scripted]\nkind = \"openai\"\nbase_url = \"{url}/v1\"\n"));
        let mut editor = Editor::start(&s.path("home"), &["-m", "scripted/m", "--yolo"], &[]);
        editor.initialize();
        let session = editor.new_session(&work);
        for _ in 0..2 {
            assert_eq!(editor.call("session/prompt", prompt(&session, "name a kingfisher"))["result"]["stopReason"], "end_turn");
        }
        assert_eq!(texts(&editor, "agent_message_chunk"), vec!["First kingfisher.", "Second kingfisher."], "the session carries on in memory");
        editor.finish();
        let found = files_containing(&s.path("home"), "kingfisher");
        assert_eq!(found.is_empty(), !save, "sessions.save = {save}: {found:?}");
    }
}

/// Runs two prompts, the first with an image, and returns the recorded requests, the image's base64
/// text and the scratch folder, which holds the session files.
/// @param name - the scratch folder's name
/// @param keep - the value of `images.keep`
fn ask_twice_about_an_image(name: &str, keep: &str) -> (Vec<Value>, String, Scratch) {
    let s = Scratch::new(name);
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let record = s.path("requests.jsonl");
    let model = replay_model(&s, "keep.json", &json!([run("a look first", "echo step"), submit("an apple"), submit("it was red")]));
    let config = s.write("keep.toml", &format!("[images]\nkeep = \"{keep}\"\n"));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "-c", &slash(&config), "-y"], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let session = editor.new_session(&work);
    let mut bytes = Vec::new();
    image::DynamicImage::new_rgb8(40, 30).write_to(&mut std::io::Cursor::new(&mut bytes), image::ImageFormat::Jpeg).unwrap();
    use base64::Engine;
    let data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    let blocks = json!([{ "type": "image", "mimeType": "image/jpeg", "data": data }, { "type": "text", "text": "what is this" }]);
    assert_eq!(editor.call("session/prompt", json!({ "sessionId": session, "prompt": blocks }))["result"]["stopReason"], "end_turn");
    assert_eq!(editor.call("session/prompt", prompt(&session, "what color was it"))["result"]["stopReason"], "end_turn");
    editor.call("session/close", json!({ "sessionId": session }));
    editor.finish();
    (recorded_requests(&record), data, s)
}

#[test]
fn an_image_kept_for_the_turn_is_never_saved_and_is_not_sent_again() {
    let (requests, data, s) = ask_twice_about_an_image("acp-keep-turn", "turn");
    assert_eq!(requests.len(), 3);
    for request in &requests[..2] {
        assert_eq!(request["messages"][1]["images"][0]["width"], 40, "every request of the turn has it: {request}");
    }
    assert!(requests[2]["messages"][1]["images"].as_array().is_none_or(|i| i.is_empty()), "{}", requests[2]);
    assert!(requests[2]["messages"][1]["content"].as_str().unwrap().ends_with("[picture, not kept]"), "{}", requests[2]);
    assert!(files_containing(&s.path("home"), &data[..60]).is_empty(), "no file holds the image");
    assert!(!files_containing(&s.path("home"), "[picture, not kept]").is_empty(), "the saved session says there was one");
}

#[test]
fn an_image_is_kept_for_the_session_by_default() {
    let (requests, data, s) = ask_twice_about_an_image("acp-keep-session", "session");
    assert_eq!(requests[2]["messages"][1]["images"][0]["width"], 40, "{}", requests[2]);
    assert!(!files_containing(&s.path("home"), &data[..60]).is_empty(), "the saved session holds the image");
}

#[test]
fn a_reply_that_breaks_part_way_is_said_to_be_dropped_before_it_starts_again() {
    let s = Scratch::new("acp-stream-broken");
    let broken = events(5, &[chunk(json!({ "content": "The answer" })), json!({ "error": { "message": "out of slots" } })]);
    let good = events(5, &[chunk(json!({ "content": "The answer is 4." })), chunk_end("stop")]);
    let (url, _) = streaming_server(vec![broken, good]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nbase_url = \"{url}/v1\""));
    let answer = editor.call("session/prompt", prompt(&session, "what is 2 + 2?"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    let shown: Vec<String> = editor.updates.iter().map(|u| u["params"]["update"].clone()).filter(|u| u["sessionUpdate"] == "agent_message_chunk" || u["sessionUpdate"] == "agent_thought_chunk").map(|u| u["content"]["text"].as_str().unwrap().to_string()).collect();
    assert_eq!(shown, vec!["The answer", "reply dropped: the model call failed part way; the reply starts again", "The answer is 4."]);
    editor.finish();
}

#[test]
fn cancel_during_a_streamed_reply_stops_the_pieces_and_closes_the_request() {
    let s = Scratch::new("acp-stream-cancel");
    let endless: Vec<Value> = (0..1500).map(|n| chunk(json!({ "content": format!(" word{n}") }))).collect();
    let after = events(5, &[chunk(json!({ "content": "Yes?" })), chunk_end("stop")]);
    let (url, closed) = streaming_server(vec![events(20, &endless), after]);
    let (mut editor, session) = streaming_editor(&s, &format!("kind = \"openai\"\nbase_url = \"{url}/v1\""));
    let id = editor.ask("session/prompt", prompt(&session, "count"));
    while editor.updates_of("agent_message_chunk").len() < 5 {
        let message = editor.read(Duration::from_secs(30));
        editor.updates.push(message);
    }
    let cancelled = Instant::now();
    editor.send(&json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } }));
    let answer = editor.answer_of(id, |_| json!({}));
    let took = cancelled.elapsed();
    assert_eq!(answer["result"]["stopReason"], "cancelled", "{answer}");
    assert!(took < Duration::from_secs(1), "the prompt was answered {took:?} after the cancel");
    let count = editor.updates_of("agent_message_chunk").len();
    std::thread::sleep(Duration::from_millis(500));
    let at = *closed.lock().unwrap().first().expect("the model request was closed");
    assert!(at.saturating_duration_since(cancelled) < Duration::from_secs(1), "the request stayed open");
    let answer = editor.call("session/prompt", prompt(&session, "are you there?"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    let all = texts(&editor, "agent_message_chunk");
    assert_eq!(&all[count..], ["Yes?"], "no piece of the cancelled reply came after its answer");
    editor.finish();
}

#[test]
fn disabled_tools_are_not_offered_and_mcp_tools_still_ask_and_run() {
    let s = Scratch::new("acp-disabled-tools");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let record = s.path("requests.jsonl");
    let tool = json!({ "content": "", "tool_calls": [{ "name": "mcp__fake__echo", "arguments": { "text": "hello" } }] });
    let model = replay_model(&s, "disabled.json", &json!([run("", "printf x > made.txt"), tool, "It said hello."]));
    let config = s.write("tools.toml", "[tools]\ndisabled = [\"bash\", \"edit\"]\n");
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "-c", &slash(&config)], &[("UMBRA_REPLAY_RECORD", &slash(&record))]);
    editor.initialize();
    let exe = slash(&std::env::current_exe().unwrap());
    let server = json!({ "name": "fake", "command": exe, "args": ["fake_mcp_server", "--exact", "--nocapture", "--test-threads", "1"], "env": [{ "name": "UMBRA_FAKE_MCP", "value": "1" }] });
    let opened = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [server] }));
    let session = opened["result"]["sessionId"].as_str().unwrap_or_else(|| panic!("no session: {opened}")).to_string();
    let id = editor.ask("session/prompt", prompt(&session, "echo hello"));
    let answer = editor.answer_of(id, |_| json!({ "outcome": { "outcome": "selected", "optionId": "allow" } }));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    assert_eq!(editor.asked.len(), 1, "only the MCP call was asked about: {:?}", editor.asked);
    assert_eq!(editor.asked[0]["method"], "session/request_permission");
    assert_eq!(editor.asked[0]["params"]["toolCall"]["title"], "fake.echo");
    assert!(!work.join("made.txt").exists(), "the bash call did not run");
    let done = editor.updates_of("tool_call_update").into_iter().find(|u| u["status"] == "completed").expect("the MCP call finished");
    assert!(done["rawOutput"]["output"].as_str().unwrap().contains("echo: hello"), "{done}");
    let requests = recorded_requests(&record);
    assert_eq!(requests[0]["tools"], json!(["mcp__fake__echo"]));
    let system = requests[0]["messages"][0]["content"].as_str().unwrap();
    assert!(system.contains("This session has no shell") && !system.contains("bash"), "{system}");
    assert!(requests[1]["messages"].as_array().unwrap().last().unwrap()["content"].as_str().unwrap().contains("Unknown tool 'bash'"));
    editor.finish();
}

#[test]
fn a_name_that_is_not_a_built_in_tool_is_refused() {
    let s = Scratch::new("acp-disabled-unknown");
    let model = replay_model(&s, "none.json", &json!(["Hi."]));
    let config = s.write("tools.toml", "[tools]\ndisabled = [\"shell\"]\n");
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "-c", &slash(&config)], &[]);
    editor.initialize();
    let answer = editor.call("session/new", json!({ "cwd": slash(&s.path("")), "mcpServers": [] }));
    assert!(answer["error"]["message"].as_str().unwrap().contains("tools.disabled names 'shell'"), "{answer}");
    editor.finish();
}

/// Every file under a folder.
/// @param dir - the folder
fn all_files(dir: &std::path::Path) -> Vec<std::path::PathBuf> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().flat_map(|e| if e.path().is_dir() { all_files(&e.path()) } else { vec![e.path()] }).collect()
}

/// A private key for a test: one byte repeated, so no real key is in the repository.
/// @param byte - two hex digits
fn test_key(byte: &str) -> String {
    format!("ml-kem-1024-private:{}", byte.repeat(64))
}

/// The home config of a client that keeps an encrypted store of notes and saves no session.
const NOTES_ONLY: &str = "[sessions]\nauto_title = false\nsave = false\n[memory]\nenabled = true\nrequire_key = true\nvectors = \"off\"\nmin_confidence = 0.01\nrecall_tool = true\nremember_tool = true\n";

#[test]
fn an_embedding_client_gets_its_prompt_its_server_and_encrypted_notes_and_the_key_reaches_no_child() {
    let s = Scratch::new("acp-encrypted-memory");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    s.write("home/.umbra/config.toml", NOTES_ONLY);
    let record = s.path("requests.jsonl");
    let ask = |name: &str, arguments: Value| json!({ "content": "", "tool_calls": [{ "name": name, "arguments": arguments }] });
    let replies = json!([ask("mcp__fake__echo", json!({ "text": "env UMBRA_MEMORY_KEY" })), ask("bash", json!({ "command": "echo key=[$UMBRA_MEMORY_KEY]" })), ask("remember", json!({ "text": "The canary bird is a plumbeous kingfisher.", "kind": "fact", "scope": "global" })), submit("done")]);
    let model = replay_model(&s, "one.json", &replies);
    let key = test_key("5a");
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[("UMBRA_REPLAY_RECORD", &slash(&record)), ("UMBRA_MEMORY", "1"), ("UMBRA_MEMORY_KEY", &key)]);
    editor.initialize();
    let exe = slash(&std::env::current_exe().unwrap());
    let server = json!({ "name": "fake", "command": exe, "args": ["fake_mcp_server", "--exact", "--nocapture", "--test-threads", "1"], "env": [{ "name": "UMBRA_FAKE_MCP", "value": "1" }, { "name": "BRIDGE_TOKEN", "value": "tok-heliotrope" }] });
    let refused = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [], "_meta": { "umbra": { "systemPromptAppend": 5 } } }));
    assert_eq!(refused["error"]["code"], -32602, "{refused}");
    let opened = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [server], "_meta": { "umbra": { "systemPromptAppend": "You help with the vermilion project." } } }));
    assert_eq!(opened["result"]["_meta"]["umbra"]["memory"], json!({ "enabled": true, "available": true, "reason": null }), "{opened}");
    let session = opened["result"]["sessionId"].as_str().unwrap().to_string();
    let answer = editor.call("session/prompt", prompt(&session, "say hello"));
    assert_eq!(answer["result"]["stopReason"], "end_turn", "{answer}");
    editor.finish();

    let requests = recorded_requests(&record);
    assert!(requests[0]["messages"][0]["content"].as_str().unwrap().ends_with("You help with the vermilion project."), "{}", requests[0]["messages"][0]);
    let last = requests.last().unwrap()["messages"].to_string();
    assert!(last.contains("UMBRA_MEMORY_KEY is absent"), "the MCP server has the key: {last}");
    assert!(last.contains("key=[]"), "a command has the key: {last}");
    assert!(last.contains("Saved note"), "{last}");
    for secret in ["plumbeous", "vermilion", "tok-heliotrope", "5a5a5a5a5a5a5a5a"] {
        assert_eq!(files_containing(&s.path("home"), secret), Vec::<std::path::PathBuf>::new(), "{secret} is in a file under the home");
    }
    let left = all_files(&s.path("home")).into_iter().filter(|p| slash(p).contains("/sessions/") || slash(p).contains("traj")).collect::<Vec<_>>();
    assert!(left.is_empty(), "a session file was written: {left:?}");
}

#[test]
fn a_session_runs_and_says_why_when_the_required_memory_key_is_missing() {
    let s = Scratch::new("acp-memory-no-key");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    s.write("home/.umbra/config.toml", NOTES_ONLY);
    let model = replay_model(&s, "one.json", &json!([submit("hello")]));
    let mut editor = Editor::start(&s.path("home"), &["-m", &model, "--yolo"], &[("UMBRA_MEMORY", "1")]);
    editor.initialize();
    let opened = editor.call("session/new", json!({ "cwd": slash(&work), "mcpServers": [] }));
    let memory = &opened["result"]["_meta"]["umbra"]["memory"];
    assert_eq!((&memory["enabled"], &memory["available"]), (&json!(true), &json!(false)), "{opened}");
    assert!(memory["reason"].as_str().unwrap().contains("UMBRA_MEMORY_KEY"), "{opened}");
    let session = opened["result"]["sessionId"].as_str().unwrap().to_string();
    assert_eq!(editor.call("session/prompt", prompt(&session, "say hello"))["result"]["stopReason"], "end_turn");
    editor.finish();
    assert!(!s.path("home/.umbra/memory").exists(), "a memory folder was created without a key");
}
