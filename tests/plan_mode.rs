//! Plan mode: `--plan-only`, `--plan`, the plan guard, the saved plan, approval on resume, the
//! approval that clears the context, the reminders, the `plan` tool, and a default session that
//! is unchanged. Runs the real binary against scripted model replies.

mod common;

use common::{read_trajectory, recorded_requests, replay_model, run_umbra_with, slash, text, Scratch};
use serde_json::{json, Value};

/// A scripted reply that runs one bash command.
/// @param command - the command
fn bash(command: &str) -> Value {
    json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": command } }] })
}

/// Runs umbra with the replay model and a request record, and returns the output.
/// @param scratch - the test folder
/// @param args - the command line after the common options
fn run(scratch: &Scratch, args: &[&str]) -> std::process::Output {
    let record = slash(&scratch.path("requests.jsonl"));
    let mut all = vec!["-y", "--no-mcp", "--exit-immediately", "--cwd"];
    let work = slash(&scratch.path("work"));
    all.push(&work);
    all.extend_from_slice(args);
    run_umbra_with(&scratch.path("home"), &all, &[("UMBRA_REPLAY_RECORD", &record)], "")
}

/// Makes the test folder with a work folder holding a README.
/// @param name - the test's name
fn setup(name: &str) -> Scratch {
    let scratch = Scratch::new(name);
    std::fs::create_dir_all(scratch.path("work")).unwrap();
    scratch.write("work/README.md", "a small project\n");
    scratch
}

/// The text of every user message of a recorded request.
/// @param request - one recorded request
fn user_texts(request: &Value) -> Vec<String> {
    request["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "user").map(|m| m["content"].as_str().unwrap_or("").to_string()).collect()
}

#[test]
fn plan_only_refuses_writes_reports_a_missed_change_and_saves_the_plan() {
    let scratch = setup("plan-only");
    let model = replay_model(&scratch, "plan.json", &json!([
        bash("echo x > a.txt"),
        { "content": "", "tool_calls": [{ "name": "edit", "arguments": { "path": "README.md", "old_text": "small", "new_text": "big" } }] },
        bash("cat README.md"),
        bash("perl -e 'open(F, \">c.txt\"); print F \"x\"; close F'"),
        "Plan: change README.md, then check it."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run(&scratch, &["-m", &model, "--plan-only", "-o", &slash(&traj), "make the project big"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!scratch.path("work/a.txt").exists(), "the redirection was refused");
    assert_eq!(std::fs::read_to_string(scratch.path("work/README.md")).unwrap(), "a small project\n", "the edit was refused");
    let trajectory = read_trajectory(&traj);
    let tools: Vec<&Value> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").collect();
    for tool in &tools[..2] {
        assert!(tool["content"].as_str().unwrap().contains("Refused while planning."), "{tool}");
    }
    assert!(tools[2]["content"].as_str().unwrap().contains("a small project"), "reading is allowed");
    assert!(tools[3]["content"].as_str().unwrap().contains("changed files while planning"), "{}", tools[3]);
    let plan = &trajectory["info"]["session"]["plan"];
    assert_eq!(plan["phase"], "ready");
    assert_eq!(plan["text"], "Plan: change README.md, then check it.");
    assert_eq!(plan["request"], "make the project big");
    assert!(plan["changed_while_planning"].as_array().unwrap().iter().any(|c| c.as_str().unwrap().contains("c.txt")));
    assert_eq!(std::fs::read_to_string(scratch.path("run.traj.plan.md")).unwrap(), "Plan: change README.md, then check it.\n");
    let first = &recorded_requests(&scratch.path("requests.jsonl"))[0];
    assert!(user_texts(first)[1].starts_with("Plan this request before doing it."), "the planning message follows the request");
}

#[test]
fn resuming_a_ready_plan_approves_it_and_the_work_runs() {
    let scratch = setup("plan-approve");
    let traj = scratch.path("run.traj.json");
    let first = replay_model(&scratch, "plan.json", &json!(["The plan: write done.txt."]));
    assert_eq!(run(&scratch, &["-m", &first, "--plan-only", "-o", &slash(&traj), "write a file"]).status.code(), Some(0));
    let second = replay_model(&scratch, "work.json", &json!([bash("echo done > done.txt"), "Finished."]));
    let output = run(&scratch, &["-m", &second, "--resume", &slash(&traj), "-o", &slash(&traj), "The plan is approved. Carry it out."]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(scratch.path("work/done.txt")).unwrap().trim(), "done", "writes run after approval");
    assert_eq!(read_trajectory(&traj)["info"]["session"]["plan"]["phase"], "executing");
    let requests = recorded_requests(&scratch.path("requests.jsonl"));
    let after = user_texts(&requests[1]);
    assert!(after.last().unwrap().starts_with("The plan is approved. Carry it out.\n\nWhere this message or the project's documents differ from your plan"));
    assert!(after.iter().any(|t| t.starts_with("Plan this request")), "the planning conversation is kept");
}

#[test]
fn an_approval_that_clears_the_context_keeps_only_the_request_and_the_plan() {
    let scratch = setup("plan-clear");
    scratch.write("plan.toml", "[plan]\napprove = \"clear\"\n");
    let config = slash(&scratch.path("plan.toml"));
    let traj = scratch.path("run.traj.json");
    let first = replay_model(&scratch, "plan.json", &json!([bash("cat README.md"), "The plan: write done.txt."]));
    assert_eq!(run(&scratch, &["-m", &first, "-c", &config, "--plan-only", "-o", &slash(&traj), "write a file"]).status.code(), Some(0));
    let second = replay_model(&scratch, "work.json", &json!(["Finished."]));
    let output = run(&scratch, &["-m", &second, "-c", &config, "--resume", &slash(&traj), "Yes, and name it done.txt. The plan is approved."]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = recorded_requests(&scratch.path("requests.jsonl"));
    let roles: Vec<&str> = requests[2]["messages"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
    assert_eq!(roles, vec!["system", "user", "user"]);
    let users = user_texts(&requests[2]);
    assert_eq!(users[0], "write a file");
    assert!(users[1].contains("The plan: write done.txt.") && users[1].contains("Yes, and name it done.txt. The plan is approved.") && users[1].ends_with("helper files in the project."), "{}", users[1]);
}

#[test]
fn plan_without_a_terminal_approves_itself_and_carries_on() {
    let scratch = setup("plan-headless");
    let model = replay_model(&scratch, "plan.json", &json!(["The plan: write done.txt.", bash("echo done > done.txt"), "Finished."]));
    let traj = scratch.path("run.traj.json");
    let output = run(&scratch, &["-m", &model, "--plan", "-o", &slash(&traj), "write a file"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(scratch.path("work/done.txt").exists());
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["submission"], "Finished.");
    assert!(trajectory["messages"].as_array().unwrap().iter().any(|m| m["content"].as_str().is_some_and(|c| c.starts_with("The plan is approved. Carry it out."))));
}

#[test]
fn the_checklist_is_sent_again_on_schedule_and_after_nothing_else() {
    let scratch = setup("plan-remind");
    scratch.write("plan.toml", "[plan]\ntracking = \"checklist\"\nremind_every = 2\n");
    let mut replies = vec![json!("- [ ] one\n- [ ] two")];
    replies.extend((0..5).map(|i| bash(&format!("echo {i}"))));
    replies.push(json!("Finished."));
    let model = replay_model(&scratch, "plan.json", &json!(replies));
    let output = run(&scratch, &["-m", &model, "-c", &slash(&scratch.path("plan.toml")), "--plan", "-o", &slash(&scratch.path("run.traj.json")), "two steps"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = recorded_requests(&scratch.path("requests.jsonl"));
    let last_is_reminder = |r: &Value| r["messages"].as_array().unwrap().last().unwrap()["content"].as_str().is_some_and(|t| t.starts_with("The approved plan again"));
    let reminded: Vec<usize> = requests.iter().enumerate().filter(|(_, r)| last_is_reminder(r)).map(|(i, _)| i).collect();
    // Request 0 plans; requests 1 and 2 follow the approval; the plan comes back before 3 and 5.
    assert_eq!(reminded, vec![3, 5], "{} requests", requests.len());
}

#[test]
fn the_plan_tool_is_offered_only_with_tool_tracking_and_keeps_the_steps() {
    let scratch = setup("plan-tool");
    scratch.write("plan.toml", "[plan]\ntracking = \"tool\"\n");
    let model = replay_model(&scratch, "plan.json", &json!([
        { "content": "", "tool_calls": [{ "name": "plan", "arguments": { "steps": [{ "step": "read", "status": "done" }, { "step": "write", "status": "pending" }] } }] },
        "Finished."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run(&scratch, &["-m", &model, "-c", &slash(&scratch.path("plan.toml")), "-o", &slash(&traj), "two steps"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = recorded_requests(&scratch.path("requests.jsonl"));
    assert!(requests[0]["tools"].as_array().unwrap().iter().any(|t| t == "plan"));
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["session"]["plan"]["steps"][1]["step"], "write");
    let plain = setup("plan-tool-off");
    let model = replay_model(&plain, "plain.json", &json!(["Hi."]));
    assert_eq!(run(&plain, &["-m", &model, "hello"]).status.code(), Some(0));
    let tools = &recorded_requests(&plain.path("requests.jsonl"))[0]["tools"];
    assert!(!tools.as_array().unwrap().iter().any(|t| t == "plan"), "{tools}");
}

/// Replaces the parts of a recorded request that depend on the machine: the path of the umbra
/// binary and the `<system_information>` block (working folder, shell).
/// @param request - one recorded request
fn normalized(mut request: Value) -> Value {
    let exe = env!("CARGO_BIN_EXE_umbra");
    let info = regex::Regex::new(r"(?s)<system_information>.*?</system_information>").unwrap();
    for message in request["messages"].as_array_mut().unwrap() {
        if let Some(content) = message["content"].as_str() {
            let replaced = content.replace(exe, "<EXE>").replace(&exe.replace('\\', "/"), "<EXE>");
            message["content"] = json!(info.replace_all(&replaced, "<system_information/>"));
        }
    }
    request
}

#[test]
fn a_default_session_sends_the_same_first_request_as_umbra_1_0_0() {
    // The golden request was recorded from the Umbra 1.0.0 release on Windows; the prompt has
    // Windows lines, so the comparison runs there.
    if !cfg!(windows) {
        return;
    }
    let scratch = setup("plan-default");
    let model = replay_model(&scratch, "plain.json", &json!(["Hi."]));
    let output = run(&scratch, &["-m", &model, "--no-instructions", "--no-skills", "add a csv export"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let first = normalized(recorded_requests(&scratch.path("requests.jsonl")).remove(0));
    let golden: Value = serde_json::from_str(include_str!("golden/default_request_windows.json")).unwrap();
    assert_eq!(first["tools"], golden["tools"]);
    assert_eq!(first["messages"], golden["messages"]);
}

/// Waits until the replay model has recorded `count` requests, then a little longer, so a line
/// typed next is read at the prompt after the turn.
/// @param record - the request record
/// @param count - the number of requests to wait for
fn wait_for_requests(record: &std::path::Path, count: usize) {
    let started = std::time::Instant::now();
    while recorded_requests(record).len() < count && started.elapsed() < std::time::Duration::from_secs(30) {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    std::thread::sleep(std::time::Duration::from_millis(400));
}

#[test]
fn at_a_terminal_a_correction_revises_the_plan_and_plan_approve_carries_it_out() {
    let scratch = setup("plan-terminal");
    let record = scratch.path("requests.jsonl");
    let model = replay_model(&scratch, "plan.json", &json!([
        "Plan A: write a.txt.",
        bash("echo b > b.txt"),
        "Plan B: write b.txt.",
        bash("echo b > b.txt"),
        "Finished."
    ]));
    let traj = scratch.path("run.traj.json");
    let envs = [("UMBRA_FORCE_INTERACTIVE", "1"), ("UMBRA_REPLAY_RECORD", &slash(&record) as &str)];
    let work = slash(&scratch.path("work"));
    let mut running = common::Running::start(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--no-fullscreen", "--cwd", &work, "-o", &slash(&traj), "/plan write a file"], &envs);
    wait_for_requests(&record, 1);
    running.type_line("use b.txt instead");
    wait_for_requests(&record, 3);
    running.type_line("/plan approve");
    wait_for_requests(&record, 5);
    let output = running.finish(std::time::Duration::from_secs(30));
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = recorded_requests(&record);
    assert_eq!(requests.len(), 5, "{}", text(&output));
    assert!(user_texts(&requests[0])[1].starts_with("Plan this request"), "/plan as the first task plans");
    let tools: Vec<&Value> = requests[2]["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").collect();
    assert!(tools[0]["content"].as_str().unwrap().contains("Refused while planning."), "the revision plans with the guard on");
    assert!(user_texts(&requests[1]).iter().any(|t| t.starts_with("You are still planning")));
    assert!(user_texts(&requests[3]).last().unwrap().starts_with("The plan is approved. Carry it out."));
    assert_eq!(std::fs::read_to_string(scratch.path("work/b.txt")).unwrap().trim(), "b", "the work runs after approval");
    let shown = text(&output);
    assert!(shown.contains("The plan is ready."), "{shown}");
    assert_eq!(read_trajectory(&traj)["info"]["session"]["plan"]["text"], "Plan B: write b.txt.");
}
