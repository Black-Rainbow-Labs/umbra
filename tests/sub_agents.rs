//! Sub agents: the `task` tool runs a sub task in a second conversation and returns only its
//! report. These tests run the real binary with a scripted model whose script lists the replies of
//! the session and of its sub agents in the order they are asked for, and read the requests each
//! one sent.

mod common;

use common::{read_trajectory, recorded_requests, replay_model, run_umbra_with, slash, text, Running, Scratch};
use serde_json::{json, Value};

/// Runs one session with sub agents on and returns the recorded requests and the trajectory.
/// @param s - the test folder
/// @param replies - the script
/// @param extra_config - extra lines for the config file
/// @param flags - extra command line flags
fn run(s: &Scratch, replies: Value, extra_config: &str, flags: &[&str]) -> (Vec<Value>, Value, String) {
    let model = replay_model(s, "script.json", &replies);
    let config = s.write("config.toml", &format!("[agents]\nenabled = true\n{extra_config}\n"));
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("notes.txt"), "one\nretry cap 5\nthree\n").unwrap();
    let (traj, record) = (s.path("run.traj.json"), s.path("record.jsonl"));
    let mut args: Vec<String> = ["-m", &model, "-y", "--no-mcp", "--no-memory", "-c", &slash(&config), "--cwd", &slash(&work), "-o", &slash(&traj)].iter().map(|a| a.to_string()).collect();
    args.extend(flags.iter().map(|f| f.to_string()));
    args.push("find the retry cap".into());
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = run_umbra_with(&s.path("home"), &args, &[("UMBRA_REPLAY_RECORD", &slash(&record))], "");
    let trajectory = if traj.exists() { read_trajectory(&traj) } else { json!({}) };
    (recorded_requests(&record), trajectory, text(&output))
}

/// A script entry that calls `task`.
/// @param agent - the agent
/// @param prompt - the prompt
fn task_call(agent: &str, prompt: &str) -> Value {
    json!({ "content": "Delegating.", "tool_calls": [{ "name": "task", "arguments": { "prompt": prompt, "agent": agent } }] })
}

/// A script entry that runs one command.
/// @param command - the command
fn bash(command: &str) -> Value {
    json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": command } }] })
}

/// The text of the last message of a request. A tool result is JSON, so its output and its
/// exception text are returned.
/// @param request - one recorded request
fn last_text(request: &Value) -> String {
    message_text(request["messages"].as_array().unwrap().last().unwrap())
}

/// The text of one message, with a tool result's JSON read.
/// @param message - one recorded message
fn message_text(message: &Value) -> String {
    let content = message["content"].as_str().unwrap_or("").to_string();
    match serde_json::from_str::<Value>(&content) {
        Ok(parsed) if parsed.get("returncode").is_some() => format!("{}{}", parsed["output"].as_str().unwrap_or(""), parsed["exception_info"].as_str().unwrap_or("")),
        _ => content,
    }
}

#[test]
fn an_inherited_child_copies_the_conversation_and_the_parent_keeps_only_the_result() {
    let s = Scratch::new("sub-inherit");
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), bash("grep -n retry notes.txt"), "The cap is at notes.txt:2. Also notes.txt:9.", "The cap is 5."]);
    let (requests, trajectory, output) = run(&s, replies, "context = \"inherit\"", &[]);
    assert_eq!(requests.len(), 4, "{output}");
    assert_eq!(requests[0]["tools"], json!(["bash", "edit", "task"]));
    assert_eq!(requests[1]["agent"], 1, "the second request is the sub agent's");
    assert_eq!(requests[1]["tools"], requests[0]["tools"], "the sub agent sends the parent's tools");
    let parent = requests[0]["messages"].as_array().unwrap();
    let child = requests[1]["messages"].as_array().unwrap();
    assert_eq!(&child[..parent.len()], &parent[..], "the sub agent starts with the parent's messages");
    assert!(last_text(&requests[1]).starts_with("Sub task started."), "the directive is the result of the task call");
    let after = requests[3]["messages"].as_array().unwrap();
    assert_eq!(after.len(), parent.len() + 2, "the parent's next request holds the call and its result only");
    let result = last_text(&requests[3]);
    assert!(result.contains("sub agent: explore, done, 1 command"), "{result}");
    assert!(result.contains("--- notes.txt:2\nretry cap 5"), "{result}");
    assert!(result.contains("not found: notes.txt:9 (the file has 3 lines)"), "{result}");
    assert!(result.contains("changed: none"), "{result}");
    assert_eq!(trajectory["info"]["model_stats"]["api_calls"], 4, "the parent's totals count the sub agent's requests");
    assert_eq!(trajectory["info"]["sub_agents"][0]["context"], "inherit");
}

#[test]
fn an_inherited_child_reads_its_directive_in_a_user_message_when_directive_place_is_message() {
    let s = Scratch::new("sub-inherit-message");
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), "The cap is at notes.txt:2.", "The cap is 5."]);
    let (requests, _, output) = run(&s, replies, "context = \"inherit\"\ndirective_place = \"message\"", &[]);
    assert_eq!(requests.len(), 3, "{output}");
    let parent = requests[0]["messages"].as_array().unwrap();
    let child = requests[1]["messages"].as_array().unwrap();
    assert_eq!(&child[..parent.len()], &parent[..], "the sub agent starts with the parent's messages");
    assert_eq!(child.len(), parent.len() + 3, "the call, its short result and the directive");
    assert_eq!(child[parent.len() + 1]["role"], "tool");
    assert_eq!(message_text(&child[parent.len() + 1]), "Sub task started. Its instructions follow in the next message.");
    let directive = &child[parent.len() + 2];
    assert_eq!(directive["role"], "user", "the directive is a user message after the result");
    assert!(directive["content"].as_str().unwrap().contains("Do only this task: Find where the retry cap is written"), "{directive}");
}

#[test]
fn a_fresh_child_gets_the_system_message_and_a_brief() {
    let s = Scratch::new("sub-fresh");
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), "It is at notes.txt:2.", "Done."]);
    let (requests, _, output) = run(&s, replies, "context = \"fresh\"", &[]);
    assert_eq!(requests.len(), 3, "{output}");
    let child = requests[1]["messages"].as_array().unwrap();
    assert_eq!(child.len(), 2, "the system message and one brief");
    assert_eq!(child[0], requests[0]["messages"][0], "the parent's system message, unchanged");
    let brief = child[1]["content"].as_str().unwrap();
    assert!(brief.contains("<task>\nFind where the retry cap is written and report the place.\n</task>"), "{brief}");
    assert!(brief.contains("find the retry cap"), "the person's request is background: {brief}");
}

#[test]
fn a_read_only_child_cannot_write_and_a_child_cannot_start_a_child() {
    let s = Scratch::new("sub-readonly");
    let replies = json!([
        task_call("explore", "Find where the retry cap is written and report the place."),
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo x > made.txt" } }, { "name": "task", "arguments": { "prompt": "Search deeper for the retry cap please." } }] },
        "Could not write. notes.txt:2 holds it.",
        "Done."
    ]);
    let (requests, _, output) = run(&s, replies, "", &[]);
    assert_eq!(requests.len(), 4, "no second sub agent started: {output}");
    let results: Vec<String> = requests[2]["messages"].as_array().unwrap().iter().rev().take(2).map(message_text).collect();
    assert!(results[1].contains("Refused: this sub task is read only. `> made.txt` changes files."), "{results:?}");
    assert!(results[0].contains("Not available in a sub task. Do the task yourself."), "{results:?}");
    assert!(!s.path("work").join("made.txt").exists());
}

#[test]
fn a_general_child_reports_what_it_changed_and_the_check_after_it() {
    let s = Scratch::new("sub-general");
    let replies = json!([
        task_call("general", "Change the retry cap in notes.txt to 7 and check it."),
        bash("sed -i.bak 's/cap 5/cap 7/' notes.txt && rm notes.txt.bak"),
        bash("grep -c 'cap 9' notes.txt"),
        "Changed the cap to 7. The check passes.",
        "Done."
    ]);
    let (requests, trajectory, output) = run(&s, replies, "", &[]);
    assert_eq!(requests.len(), 5, "{output}");
    let result = last_text(&requests[4]);
    assert!(result.contains("changed: M notes.txt: 1 line changed at line 2"), "{result}");
    assert!(result.contains("after the last change: `grep -c 'cap 9' notes.txt` returned 1"), "a failing check is shown beside the claim: {result}");
    assert_eq!(trajectory["info"]["sub_agents"][0]["changed"], json!(["M notes.txt: 1 line changed at line 2"]));
}

#[test]
fn a_child_at_its_step_limit_is_asked_for_its_report() {
    let s = Scratch::new("sub-limit");
    let replies = json!([
        task_call("explore", "Find where the retry cap is written and report the place."),
        bash("cat notes.txt"),
        bash("echo still looking"),
        "The cap is at notes.txt:2.",
    ]);
    let (requests, trajectory, output) = run(&s, replies, "[agents.explore]\nsteps = 2", &[]);
    assert_eq!(requests.len(), 4, "{output}");
    assert!(last_text(&requests[2]).starts_with("This is your last step."), "the last step message comes before the last request");
    let result = last_text(&requests[3]);
    assert!(result.starts_with("sub agent: explore, step limit, 1 command"), "{result}");
    assert!(result.contains("report (the sub agent's own account):\n\n"), "the report is the text of the last reply, empty here: {result}");
    assert_eq!(trajectory["info"]["sub_agents"][0]["status"], "step limit");
}

#[test]
fn the_tool_is_not_offered_with_the_setting_off_or_with_no_agents() {
    let s = Scratch::new("sub-off");
    let (requests, _, output) = run(&s, json!(["Hello."]), "", &["--no-agents"]);
    assert_eq!(requests[0]["tools"], json!(["bash", "edit"]), "{output}");
}

#[test]
fn a_bad_call_is_refused_with_the_reason() {
    let s = Scratch::new("sub-bad");
    let replies = json!([{ "content": "", "tool_calls": [{ "name": "task", "arguments": { "prompt": "Find the retry cap in the notes.", "instructions": "be quick" } }] }, "Done."]);
    let (requests, _, output) = run(&s, replies, "", &[]);
    assert_eq!(requests.len(), 2, "no sub agent started: {output}");
    assert!(last_text(&requests[1]).contains("Unknown argument 'instructions': put the instructions in `prompt`."));
}

#[test]
fn a_report_gets_the_cited_lines_and_a_missing_place_is_named() {
    let s = Scratch::new("sub-excerpts");
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), "The cap is at notes.txt:2, in notes.txt:1-3. Also gone.txt:4 and notes.txt:9.", "Done."]);
    let (requests, _, output) = run(&s, replies, "context = \"fresh\"", &[]);
    assert_eq!(requests.len(), 3, "{output}");
    let result = last_text(&requests[2]);
    assert!(result.contains("excerpts (copied from the files by Umbra):"), "{result}");
    assert!(result.contains("--- notes.txt:2\nretry cap 5\n"), "the excerpt equals the file's line: {result}");
    assert!(result.contains("--- notes.txt:1-3\none\nretry cap 5\nthree\n"), "{result}");
    assert!(result.contains("not found: gone.txt:4 (no such file)"), "{result}");
    assert!(result.contains("not found: notes.txt:9 (the file has 3 lines)"), "{result}");
}

#[test]
fn a_long_report_is_cut_and_saved_whole() {
    let s = Scratch::new("sub-long");
    let long = format!("The cap is at notes.txt:2. {}", "More detail about the search. ".repeat(40));
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), long.clone(), "Done."]);
    let (requests, _, output) = run(&s, replies, "context = \"fresh\"\nreport_chars = 300", &[]);
    assert_eq!(requests.len(), 3, "{output}");
    let result = last_text(&requests[2]);
    assert!(result.contains("characters of the report left out"), "{result}");
    let path = result.split("(the whole report is in ").nth(1).and_then(|rest| rest.split(')').next()).unwrap_or_else(|| panic!("no saved path: {result}"));
    assert_eq!(std::fs::read_to_string(path).unwrap(), long.trim(), "the saved file holds the whole report");
}

#[test]
fn plan_mode_refuses_general_and_runs_explore() {
    let s = Scratch::new("sub-plan");
    let replies = json!([
        task_call("general", "Change the retry cap in notes.txt to 7 and check it."),
        task_call("explore", "Find where the retry cap is written and report the place."),
        "It is at notes.txt:2.",
        "Plan: change notes.txt:2 to cap 7, then check it."
    ]);
    let (requests, _, output) = run(&s, replies, "", &["--plan-only"]);
    assert_eq!(requests.len(), 4, "{output}");
    assert!(last_text(&requests[1]).contains("Refused while planning. The general agent changes files"), "{}", last_text(&requests[1]));
    assert!(last_text(&requests[3]).starts_with("sub agent: explore"), "{}", last_text(&requests[3]));
    assert_eq!(std::fs::read_to_string(s.path("work").join("notes.txt")).unwrap(), "one\nretry cap 5\nthree\n");
}

/// A hook program that logs its input and denies every call.
const DENY_HOOK: &str = r#"
import { appendFileSync, readFileSync } from "node:fs";
appendFileSync(process.argv[2], readFileSync(0, "utf8").trim() + "\n");
console.log(JSON.stringify({ decision: "deny", reason: "no commands in a sub task" }));
"#;

#[test]
fn a_hook_denies_a_child_command_and_its_payload_names_the_agent() {
    let s = Scratch::new("sub-hook");
    let program = slash(&s.write("hook.mjs", DENY_HOOK));
    let log = s.path("hook-log.jsonl");
    let hook = format!("context = \"fresh\"\n\n[[hooks.pre_tool_use]]\nname = \"deny child\"\ntool = \"bash\"\nrun = [\"node\", \"{program}\", \"{}\"]\n", slash(&log));
    let replies = json!([task_call("explore", "Find where the retry cap is written and report the place."), bash("cat notes.txt"), "Could not read it.", "Done."]);
    let (requests, _, output) = run(&s, replies, &hook, &[]);
    assert_eq!(requests.len(), 4, "{output}");
    assert!(last_text(&requests[2]).contains("no commands in a sub task"), "the child's model reads the reason: {}", last_text(&requests[2]));
    let payload: Value = serde_json::from_str(std::fs::read_to_string(&log).unwrap().lines().next().unwrap()).unwrap();
    assert_eq!(payload["agent"]["name"], "explore", "{payload}");
}

#[test]
fn ctrl_c_during_a_child_command_ends_the_child_and_the_session_resumes() {
    let s = Scratch::new("sub-interrupt");
    let model = replay_model(&s, "script.json", &json!([task_call("general", "Change the retry cap in notes.txt to 7 and check it."), bash("sleep 30 && echo late > late.txt"), "never", "never"]));
    let config = s.write("config.toml", "[agents]\nenabled = true\n");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("notes.txt"), "one\nretry cap 5\nthree\n").unwrap();
    let traj = s.path("run.traj.json");
    let args = ["-m", model.as_str(), "-y", "--no-mcp", "--no-memory", "-c", &slash(&config), "--cwd", &slash(&work), "-o", &slash(&traj), "--exit-immediately", "find the retry cap"];
    let running = Running::start(&s.path("home"), &args, &[]);
    std::thread::sleep(std::time::Duration::from_secs(3));
    if !running.ctrl_c() {
        eprintln!("skipped: this machine cannot send a console event");
        return;
    }
    let output = running.finish(std::time::Duration::from_secs(15));
    assert_eq!(output.status.code(), Some(130), "{}", text(&output));
    assert!(!work.join("late.txt").exists(), "the child's command was stopped");
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["sub_agents"][0]["status"], "interrupted", "{}", trajectory["info"]["sub_agents"]);
    let messages = trajectory["messages"].as_array().unwrap();
    let calls = messages.iter().filter(|m| m["role"] == "assistant").flat_map(|m| m["tool_calls"].as_array().cloned().unwrap_or_default()).count();
    let results = messages.iter().filter(|m| m["role"] == "tool").count();
    assert_eq!(calls, results, "every tool call has a result: {messages:?}");
    let next = replay_model(&s, "next.json", &json!(["Resumed."]));
    let resumed = run_umbra_with(&s.path("home"), &["-m", &next, "-y", "--no-mcp", "--no-memory", "-c", &slash(&config), "--continue", "--cwd", &slash(&work), "carry on"], &[], "");
    assert_eq!(resumed.status.code(), Some(0), "{}", text(&resumed));
}

/// Waits until the record holds at least `count` requests, then half a second more so the
/// question that follows is on the screen before a line is typed.
/// @param record - the record file
/// @param count - the number of requests
fn wait_for_requests(record: &std::path::Path, count: usize) {
    let started = std::time::Instant::now();
    while recorded_requests(record).len() < count && started.elapsed() < std::time::Duration::from_secs(20) {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    std::thread::sleep(std::time::Duration::from_millis(500));
}

#[test]
fn in_confirm_mode_a_child_command_asks_and_a_typed_reason_reaches_the_child() {
    let s = Scratch::new("sub-confirm");
    let model = replay_model(&s, "script.json", &json!([task_call("explore", "Find where the retry cap is written and report the place."), bash("cat notes.txt"), "It is at notes.txt:2.", "Done."]));
    let config = s.write("config.toml", "[agents]\nenabled = true\ncontext = \"fresh\"\n");
    let work = s.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("notes.txt"), "one\nretry cap 5\nthree\n").unwrap();
    let record = s.path("record.jsonl");
    let envs = [("UMBRA_FORCE_INTERACTIVE", "1"), ("UMBRA_REPLAY_RECORD", &slash(&record) as &str)];
    let args = ["-m", model.as_str(), "--mode", "confirm", "--no-mcp", "--no-memory", "-c", &slash(&config), "--cwd", &slash(&work), "find the retry cap"];
    let mut running = Running::start(&s.path("home"), &args, &envs);
    wait_for_requests(&record, 1);
    running.type_line("");
    wait_for_requests(&record, 2);
    running.type_line("use grep instead");
    let output = running.finish(std::time::Duration::from_secs(30));
    let requests = recorded_requests(&record);
    let lasts: Vec<String> = requests.iter().map(last_text).collect();
    assert_eq!(requests.len(), 4, "{}\n{lasts:#?}", text(&output));
    let child_second = last_text(&requests[2]);
    assert!(child_second.contains("The user rejected your commands with the following message: use grep instead"), "{child_second}");
}
