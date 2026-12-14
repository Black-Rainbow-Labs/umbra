//! Runs the real binary against scripted model replies and checks what the agent loop did: the
//! commands it ran, how it ended, and the trajectory it wrote.

mod common;

use common::{read_trajectory, recorded_requests, run_umbra, run_umbra_with, slash, text, Running, Scratch};
use serde_json::json;

/// Writes a replay script and returns the `-m` value for it.
/// @param scratch - the test folder
/// @param replies - the scripted replies
fn script(scratch: &Scratch, replies: serde_json::Value) -> String {
    let path = scratch.write("script.json", &replies.to_string());
    format!("replay/{}", slash(&path))
}

#[test]
fn tool_mode_runs_commands_and_submits() {
    let scratch = Scratch::new("submit");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let model = script(&scratch, json!([
        { "content": "Writing the file.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt && cat out.txt" } }] },
        { "content": "Done.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT && echo the answer" } }] }
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--cwd", &slash(&work), "-o", &slash(&traj), "write a file"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(work.join("out.txt")).unwrap().trim(), "hello");
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["exit_status"], "Submitted");
    assert_eq!(trajectory["info"]["submission"].as_str().unwrap().trim(), "the answer");
    assert_eq!(trajectory["trajectory_format"], "mini-swe-agent-1.1");
    let roles: Vec<&str> = trajectory["messages"].as_array().unwrap().iter().map(|m| m["role"].as_str().unwrap()).collect();
    assert_eq!(roles, vec!["system", "user", "assistant", "tool", "assistant", "tool", "exit"]);
}

#[test]
fn text_mode_recovers_from_a_format_error() {
    let scratch = Scratch::new("format");
    let model = script(&scratch, json!([
        "I forgot the code block.",
        "THOUGHT: now properly.\n\n```umbra_bash\necho COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT\n```"
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "--text", "--finish", "submit", "-y", "--no-mcp", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let errors: Vec<_> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["extra"]["interrupt_type"] == "FormatError").collect();
    assert_eq!(errors.len(), 1);
    assert!(errors[0]["content"].as_str().unwrap().contains("Expected exactly 1 action, found 0."));
}

#[test]
fn three_format_errors_in_a_row_end_the_run() {
    let scratch = Scratch::new("repeated");
    let model = script(&scratch, json!(["no action", "still none", "nothing"]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "--text", "--finish", "submit", "-y", "--no-mcp", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(1), "{}", text(&output));
    assert_eq!(read_trajectory(&traj)["info"]["exit_status"], "RepeatedFormatError");
}

#[test]
fn a_greeting_gets_one_reply_and_the_turn_ends() {
    let scratch = Scratch::new("hello");
    let model = script(&scratch, json!(["Hi! What would you like to work on?"]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "-q", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "Hello"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(String::from_utf8_lossy(&output.stdout), "Hi! What would you like to work on?", "--quiet prints the reply");
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["exit_status"], "Replied");
    assert_eq!(trajectory["info"]["model_stats"]["api_calls"], 1);
    let messages = trajectory["messages"].as_array().unwrap();
    assert_eq!(messages[1]["content"], "Hello", "the person's words reach the model as they are");
    assert!(!messages[0]["content"].as_str().unwrap().contains("COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT"));
    let roles: Vec<&str> = messages.iter().map(|m| m["role"].as_str().unwrap()).collect();
    assert_eq!(roles, vec!["system", "user", "assistant", "exit"]);
}

#[test]
fn the_submit_style_still_rejects_a_reply_without_a_command() {
    let scratch = Scratch::new("hello-submit");
    let model = script(&scratch, json!(["Hi!", "Hi!", "Hi!"]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "--finish", "submit", "-y", "--no-mcp", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "Hello"]);
    assert_eq!(output.status.code(), Some(1), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["exit_status"], "RepeatedFormatError");
    assert!(trajectory["messages"][1]["content"].as_str().unwrap().starts_with("Please solve this issue: Hello"));
}

#[test]
fn a_follow_up_continues_the_conversation_after_a_reply() {
    let scratch = Scratch::new("follow-up");
    let record = scratch.path("requests.jsonl");
    let model = script(&scratch, json!([
        "Hi! What would you like to work on?",
        { "content": "Listing.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo listed" } }] },
        "There is one file."
    ]));
    let traj = scratch.path("run.traj.json");
    let envs = [("UMBRA_FORCE_INTERACTIVE", "1"), ("UMBRA_REPLAY_RECORD", &slash(&record) as &str)];
    // The follow up is typed once the first reply is in, as a person would. Typed earlier, it is
    // read while the first turn runs and goes to the model as a message sent during the turn.
    let mut running = Running::start(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "Hello"], &envs);
    let started = std::time::Instant::now();
    while recorded_requests(&record).is_empty() && started.elapsed() < std::time::Duration::from_secs(20) {
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    std::thread::sleep(std::time::Duration::from_millis(300));
    running.type_line("list the files");
    let output = running.finish(std::time::Duration::from_secs(30));
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let requests = recorded_requests(&record);
    assert_eq!(requests.len(), 3);
    let second: Vec<&str> = requests[1]["messages"].as_array().unwrap().iter().filter_map(|m| m["content"].as_str()).collect();
    assert_eq!(second[second.len() - 2], "Hi! What would you like to work on?", "the model sees its own reply");
    assert_eq!(second[second.len() - 1], "list the files", "the follow up is the person's words");
    let shown = text(&output);
    assert_eq!(shown.matches("There is one file.").count(), 1, "the final reply is shown once:\n{shown}");
    assert_eq!(read_trajectory(&traj)["info"]["exit_status"], "Replied");
}

#[test]
fn the_step_limit_stops_the_run() {
    let scratch = Scratch::new("limit");
    let reply = json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo step" } }] });
    let model = script(&scratch, json!([reply.clone(), reply.clone(), reply]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--step-limit", "2", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(1), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    assert_eq!(trajectory["info"]["exit_status"], "LimitsExceeded");
    assert_eq!(trajectory["info"]["model_stats"]["api_calls"], 2);
}

#[test]
fn a_command_that_runs_too_long_is_killed() {
    let scratch = Scratch::new("timeout");
    scratch.write("short.toml", "[environment]\ntimeout = 1\n");
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "sleep 20" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
    ]));
    let traj = scratch.path("run.traj.json");
    let started = std::time::Instant::now();
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "-c", &slash(&scratch.path("short.toml")), "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert!(started.elapsed().as_secs() < 15, "the command was not killed");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let tool = &read_trajectory(&traj)["messages"][3];
    assert_eq!(tool["extra"]["returncode"], -1);
    assert!(tool["extra"]["exception_info"].as_str().unwrap().contains("timed out after 1 seconds"));
}

#[test]
fn unknown_tools_are_reported_to_the_model() {
    let scratch = Scratch::new("unknown");
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "str_replace_editor", "arguments": {} }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let message = &read_trajectory(&traj)["messages"][2];
    assert!(message["content"].as_str().unwrap().contains("Unknown tool 'str_replace_editor'."));
}

#[test]
fn confirm_mode_refuses_to_run_without_a_terminal() {
    let scratch = Scratch::new("confirm");
    let model = script(&scratch, json!(["x"]));
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "--no-mcp", "--cwd", &slash(&scratch.root), "task"]);
    assert_eq!(output.status.code(), Some(2));
    assert!(text(&output).contains("Pass --yolo"));
}

/// With no model set, an interactive start says so before it asks for a task, so what the person
/// types is never taken and thrown away when the run fails.
#[test]
fn no_model_is_reported_before_the_prompt() {
    let scratch = Scratch::new("no-model");
    let envs = [("UMBRA_FORCE_INTERACTIVE", "1")];
    let output = run_umbra_with(&scratch.path("home"), &["--no-mcp", "--cwd", &slash(&scratch.root)], &envs, "hello\n");
    let shown = text(&output);
    assert_eq!(output.status.code(), Some(2), "{shown}");
    assert!(shown.contains("no model set"), "{shown}");
    assert!(shown.contains("umbra setup"), "the message names the setup command:\n{shown}");
    assert!(!shown.contains("What do you want to do?"), "no prompt is shown when no model can answer it:\n{shown}");
}

#[test]
fn a_reply_right_after_a_file_change_gets_one_finish_check() {
    let scratch = Scratch::new("finish-check");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "finish_check = true
requirement_check = \"off\"
").unwrap();
    let model = script(&scratch, json!([
        { "content": "Writing the file.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt" } }] },
        "Done, the file is written.",
        "Still done."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "write a file"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let messages = trajectory["messages"].as_array().unwrap();
    let checks = messages.iter().filter(|m| m["extra"]["interrupt_type"] == "FinishCheck").count();
    assert_eq!(checks, 1, "exactly one finish check");
    assert_eq!(trajectory["info"]["exit_status"], "Replied");
    assert_eq!(trajectory["info"]["submission"], "Still done.");
}

#[test]
fn the_same_short_command_three_replies_in_a_row_gets_one_repeat_notice() {
    let scratch = Scratch::new("repeat-notice");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "repeat_notice_after = 3
requirement_check = \"off\"
").unwrap();
    let step = |n: u32| json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": format!("echo step {n} >> log.txt") } }] });
    let model = script(&scratch, json!([step(1), step(2), step(3), step(4), step(5), "All five steps are written."]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "write five steps"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let results: Vec<&str> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").map(|m| m["content"].as_str().unwrap()).collect();
    let notice = "If the next commands do not depend on each other's output, send them as several tool calls in one reply.";
    assert_eq!(results.len(), 5);
    assert!(!results[1].contains(notice), "two replies are not enough");
    assert!(results[2].ends_with(notice), "the third result ends with the notice: {}", results[2]);
    assert_eq!(results.iter().filter(|r| r.contains(notice)).count(), 1, "once per turn");
}

#[test]
fn a_tool_call_written_as_text_is_sent_back_instead_of_ending_the_turn() {
    let scratch = Scratch::new("text-tool-call");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "text_tool_call_check = true
requirement_check = \"off\"
").unwrap();
    let written = "Fixing both:

<tool_call>
<function=edit>>
<parameter=path>
out.txt
</parameter>
</function>
</tool_call>";
    let model = script(&scratch, json!([
        written,
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt" } }] },
        "Done, the file is written."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "write a file"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let messages = trajectory["messages"].as_array().unwrap();
    assert_eq!(messages.iter().filter(|m| m["extra"]["interrupt_type"] == "FormatError").count(), 1, "the written call is sent back once");
    assert!(work.join("out.txt").exists(), "the call sent again runs");
    assert_eq!(trajectory["info"]["submission"], "Done, the file is written.");
}

#[test]
fn the_requirement_check_message_asks_once_on_a_listed_first_request() {
    let scratch = Scratch::new("requirement-check");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "requirement_check = \"message\"\n").unwrap();
    let model = script(&scratch, json!([
        { "content": "Writing.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt" } }] },
        { "content": "Checking.", "tool_calls": [{ "name": "bash", "arguments": { "command": "cat out.txt" } }] },
        "Done.",
        "Checked every item. Done."
    ]));
    let traj = scratch.path("run.traj.json");
    let task = "Do these:\n1. write out.txt\n2. say hello\n3. keep it short\n4. use one line\n5. stop";
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), task]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let checks: Vec<_> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["extra"]["interrupt_type"] == "FinishCheck").collect();
    assert_eq!(checks.len(), 1, "exactly one requirement check");
    assert!(checks[0]["content"].as_str().unwrap_or_default().contains("read the request again"), "{:?}", checks[0]);
    assert_eq!(trajectory["info"]["submission"], "Checked every item. Done.");
}

#[test]
fn a_reply_after_a_check_command_ends_the_turn() {
    let scratch = Scratch::new("finish-check-ran");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "finish_check = true
").unwrap();
    let model = script(&scratch, json!([
        { "content": "Writing.", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo hello > out.txt" } }] },
        { "content": "Checking.", "tool_calls": [{ "name": "bash", "arguments": { "command": "cat out.txt" } }] },
        "Done."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "write a file"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let checks = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["extra"]["interrupt_type"] == "FinishCheck").count();
    assert_eq!(checks, 0);
    assert_eq!(trajectory["info"]["submission"], "Done.");
}

#[test]
fn the_edit_tool_changes_only_the_match_when_it_is_on() {
    let scratch = Scratch::new("edit-tool");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("a.txt"), b"one\r\ntwo\r\n").unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    std::fs::write(scratch.path("home/.umbra/config.toml"), "edit_tool = true\nfinish_check = false\n").unwrap();
    let model = script(&scratch, json!([
        { "content": "Editing.", "tool_calls": [{ "name": "edit", "arguments": { "path": "a.txt", "old_text": "two", "new_text": "two\nthree" } }] },
        "Done."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "add a line"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read(work.join("a.txt")).unwrap(), b"one\r\ntwo\r\nthree\r\n");
    let tools = read_trajectory(&traj)["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").count();
    assert_eq!(tools, 1);
}

#[test]
fn the_model_can_give_one_command_a_longer_timeout_up_to_the_maximum() {
    let scratch = Scratch::new("timeout-arg");
    scratch.write("short.toml", "[environment]\ntimeout = 1\nmax_timeout = 3\n");
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "sleep 2 && echo slept", "timeout": 30 } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "sleep 20", "timeout": 30 } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "-c", &slash(&scratch.path("short.toml")), "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let messages = read_trajectory(&traj)["messages"].as_array().unwrap().clone();
    assert_eq!(messages[3]["extra"]["raw_output"].as_str().unwrap().trim(), "slept", "the asked for timeout let a 2 second command finish");
    let stopped = messages[5]["extra"]["exception_info"].as_str().unwrap();
    assert!(stopped.contains("timed out after 3 seconds") && stopped.contains("in the background"), "the maximum caps the ask: {stopped}");
}

#[test]
fn with_persistent_shell_cd_and_export_carry_over_and_the_exit_code_is_kept() {
    let scratch = Scratch::new("persistent-shell");
    std::fs::create_dir_all(scratch.path("work/sub")).unwrap();
    scratch.write("shell.toml", "[environment]\npersistent_shell = true\n");
    let call = |c: &str| json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": c } }] });
    let model = script(&scratch, json!([call("cd sub && export UMBRA_X=kept"), call("pwd; echo $UMBRA_X; false"), "Done."]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "-c", &slash(&scratch.path("shell.toml")), "--cwd", &slash(&scratch.path("work")), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let messages = read_trajectory(&traj)["messages"].as_array().unwrap().clone();
    let second = &messages[5]["extra"];
    let printed = second["raw_output"].as_str().unwrap();
    assert!(printed.trim_end().ends_with("kept") && printed.contains("/sub"), "the second command started in sub with UMBRA_X set: {printed}");
    assert_eq!(second["returncode"], 1, "the command's own exit code is kept");
}

#[test]
fn with_command_file_a_long_heredoc_and_doubled_backslashes_arrive_whole() {
    let scratch = Scratch::new("command-file");
    std::fs::create_dir_all(scratch.path("work/sub")).unwrap();
    std::fs::create_dir_all(scratch.path("tmp")).unwrap();
    scratch.write("shell.toml", "[environment]\npersistent_shell = true\ncommand_file = true\n");
    let mut body: String = (0..400).map(|i| format!("line {i:04} of the long file, written by one heredoc command\n")).collect();
    body.push_str("pattern a\\\\|b and x\\\\ny stay doubled\n");
    assert!(body.len() > 20_000);
    let call = |c: String, t: Option<u64>| json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": match t { Some(t) => json!({ "command": c, "timeout": t }), None => json!({ "command": c }) } }] });
    let first = format!("cd sub && export UMBRA_X=kept\ncat > big.txt <<'EOF'\n{body}EOF");
    let model = script(&scratch, json!([call(first, None), call("pwd; echo $UMBRA_X; false".into(), None), call("sleep 20".into(), Some(2)), "Done."]));
    let traj = scratch.path("run.traj.json");
    let tmp = slash(&scratch.path("tmp"));
    let args = ["-m", model.as_str(), "-y", "--no-mcp", "--exit-immediately", "-c", &slash(&scratch.path("shell.toml")), "--cwd", &slash(&scratch.path("work")), "-o", &slash(&traj), "task"];
    let output = run_umbra_with(&scratch.path("home"), &args, &[("TMP", tmp.as_str()), ("TEMP", tmp.as_str()), ("TMPDIR", tmp.as_str())], "");
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(scratch.path("work/sub/big.txt")).unwrap(), body, "the file has exactly the bytes sent");
    let messages = read_trajectory(&traj)["messages"].as_array().unwrap().clone();
    let tools: Vec<&serde_json::Value> = messages.iter().filter(|m| m["role"] == "tool").collect();
    let printed = tools[1]["extra"]["raw_output"].as_str().unwrap();
    assert!(printed.trim_end().ends_with("kept") && printed.contains("/sub"), "the shell state carries over: {printed}");
    assert_eq!(tools[1]["extra"]["returncode"], 1, "the command's own exit code is kept");
    assert!(tools[2]["extra"]["exception_info"].as_str().unwrap_or("").contains("timed out after 2 seconds"), "the timeout still stops the command: {}", tools[2]);
    let left: Vec<String> = std::fs::read_dir(scratch.path("tmp")).unwrap().filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.starts_with("umbra-command-")).collect();
    assert!(left.is_empty(), "no script file is left in the temp folder: {left:?}");
}

/// Runs one command that prints the byte E9 (e acute in code page 1252) with the given
/// `environment.output_code_page` value and returns what the model was shown.
/// @param name - the test's name
/// @param code_page - the setting's value
fn printed_ansi_letter(name: &str, code_page: bool) -> String {
    let scratch = Scratch::new(name);
    std::fs::create_dir_all(scratch.path("work")).unwrap();
    scratch.write("page.toml", &format!("[environment]\noutput_code_page = {code_page}\n"));
    let call = json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "printf '# R\\351glages\\n'; echo 'Réglages'" } }] });
    let model = script(&scratch, json!([call, "Done."]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "-c", &slash(&scratch.path("page.toml")), "--cwd", &slash(&scratch.path("work")), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let messages = read_trajectory(&traj)["messages"].as_array().unwrap().clone();
    messages.iter().find(|m| m["role"] == "tool").unwrap()["extra"]["raw_output"].as_str().unwrap().to_string()
}

#[test]
fn with_output_code_page_a_letter_printed_in_the_ansi_code_page_reaches_the_model() {
    let off = printed_ansi_letter("code-page-off", false);
    assert!(off.contains("# R\u{FFFD}glages") && off.contains("Réglages"), "without the setting the byte is a replacement character: {off}");
    let on = printed_ansi_letter("code-page-on", true);
    if cfg!(windows) {
        assert!(on.contains("# Réglages\n") && on.contains("Réglages"), "the ANSI line and the UTF-8 line both read right: {on}");
    } else {
        assert_eq!(on, off, "other systems keep the UTF-8 decode");
    }
}

/// Runs four commands that leave the working directory and one that stays, with the given
/// workspace guard setting, and returns the tool messages of the trajectory.
/// @param name - the test's name
/// @param guard - the `environment.workspace_guard` value
fn run_outside_commands(name: &str, guard: &str) -> Vec<serde_json::Value> {
    let scratch = Scratch::new(name);
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    scratch.write("guard.toml", &format!("[environment]\nworkspace_guard = \"{guard}\"\n"));
    let commands = ["ls ~", "cat /c/Users/x/y", "ls ../../..", "find / -maxdepth 0 -name a", "echo inside > in.txt && cat in.txt"];
    let mut replies: Vec<serde_json::Value> = commands.iter().map(|c| json!({ "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": c } }] })).collect();
    replies.push(json!("Done."));
    let model = script(&scratch, json!(replies));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "-c", &slash(&scratch.path("guard.toml")), "--cwd", &slash(&work), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(work.join("in.txt")).unwrap().trim(), "inside");
    read_trajectory(&traj)["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").cloned().collect()
}

#[test]
fn the_workspace_guard_refuses_commands_that_name_an_outside_path() {
    let tools = run_outside_commands("guard-block", "block");
    let named = ["~", "/c/Users/x/y", "../../..", "/"];
    for (tool, path) in tools.iter().zip(named) {
        let error = tool["extra"]["exception_info"].as_str().unwrap();
        if path == "/c/Users/x/y" && !cfg!(windows) {
            continue;
        }
        assert!(error.starts_with("Not run.") && error.contains(&format!("`{path}`")), "{error}");
        assert_eq!(tool["extra"]["blocked_path"], path);
    }
    assert_eq!(tools[4]["extra"]["raw_output"].as_str().unwrap().trim(), "inside");
}

#[test]
fn the_workspace_guard_off_runs_every_command() {
    let tools = run_outside_commands("guard-off", "off");
    assert!(tools.iter().all(|t| t["extra"]["blocked_path"].is_null()), "{tools:?}");
    assert!(!tools[0]["extra"]["raw_output"].as_str().unwrap().is_empty(), "ls ~ ran");
}

#[test]
fn the_shell_is_moved_back_when_it_ends_outside_the_working_directory() {
    let scratch = Scratch::new("guard-cd");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    scratch.write("guard.toml", "[environment]\nworkspace_guard = \"block\"\n");
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cd \"$(echo Li4vLi4vLi4= | base64 -d)\"" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "pwd -W 2>/dev/null || pwd" } }] },
        "Done."
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "-c", &slash(&scratch.path("guard.toml")), "--cwd", &slash(&work), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let tools: Vec<_> = read_trajectory(&traj)["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").cloned().collect();
    assert!(tools[0]["extra"]["raw_output"].as_str().unwrap().contains("was moved back"), "{:?}", tools[0]);
    let pwd = tools[1]["extra"]["raw_output"].as_str().unwrap().trim().replace('\\', "/").to_lowercase();
    assert!(pwd.ends_with("/work"), "{pwd}");
}

#[test]
fn a_reply_cut_at_the_reply_limit_is_kept_and_asked_again_once() {
    let scratch = Scratch::new("reply-limit");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::create_dir_all(scratch.path("home/.umbra")).unwrap();
    let model = script(&scratch, json!([
        { "content": "", "finish_reason": "length", "choices": [{ "message": { "reasoning_content": "thinking for a long time" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo acted" } }] },
        "Done."
    ]));
    std::fs::write(scratch.path("home/.umbra/config.toml"), format!("model = \"cut/{}\"\n[providers.cut]\nkind = \"replay\"\nreply_limit = 4000\n", model.trim_start_matches("replay/"))).unwrap();
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let messages = read_trajectory(&traj)["messages"].as_array().unwrap().clone();
    let limit = messages.iter().position(|m| m["extra"]["interrupt_type"] == "ReplyLimit").expect("the reply limit line");
    assert_eq!(messages[limit - 1]["role"], "assistant", "the cut reply is kept");
    assert!(messages[limit]["content"].as_str().unwrap().starts_with("Your thinking reached the limit"));
    assert!(messages.iter().all(|m| m["extra"]["interrupt_type"] != "FormatError"), "not a format error");
    assert_eq!(read_trajectory(&traj)["info"]["exit_status"], "Replied");
}

/// Runs `cd sub`, a write in it, and `cd ..` with `environment.show_cwd` set, and returns the
/// three tool results as the model saw them and the resumed session's first request.
/// @param show - the value of `environment.show_cwd`
fn shell_directory_results(show: bool) -> (Vec<serde_json::Value>, serde_json::Value) {
    let scratch = Scratch::new(if show { "show-cwd" } else { "hide-cwd" });
    let work = scratch.path("work");
    std::fs::create_dir_all(work.join("sub")).unwrap();
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cd sub" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo x > f.txt" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cd .." } }] },
        "Done."
    ]));
    scratch.write("home/.umbra/config.toml", &format!("[environment]\nshow_cwd = {show}\n"));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(work.join("sub/f.txt").exists(), "the shell kept its directory");
    let trajectory = read_trajectory(&traj);
    let tools: Vec<_> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").cloned().collect();
    (tools, trajectory)
}

#[test]
fn a_command_result_names_the_shell_directory_below_the_working_directory() {
    let (tools, _) = shell_directory_results(true);
    let shown: Vec<serde_json::Value> = tools.iter().map(|m| serde_json::from_str(m["content"].as_str().unwrap()).unwrap()).collect();
    assert_eq!(shown[0]["cwd"], "sub");
    assert_eq!(shown[1]["cwd"], "sub");
    assert!(shown[2].get("cwd").is_none(), "back at the working directory: {:?}", shown[2]);
    assert_eq!(tools[0]["extra"]["cwd"], "sub", "the directory is kept for the journal");
}

#[test]
fn no_shell_directory_when_show_cwd_is_off() {
    let (tools, _) = shell_directory_results(false);
    assert!(tools.iter().all(|m| !m["content"].as_str().unwrap().contains("\"cwd\"") && m["extra"].get("cwd").is_none()), "{tools:?}");
}

#[test]
fn a_command_result_lists_the_files_the_command_changed() {
    let scratch = Scratch::new("change-summary");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    let rows: String = (1..=50).map(|i| format!("row {i}\n")).chain((1..=10).map(|i| format!("keep {i}\n"))).collect();
    std::fs::write(work.join("rows.txt"), rows).unwrap();
    std::fs::write(work.join("Makefile"), "all:\n\techo hi\n").unwrap();
    std::fs::write(work.join("bom.txt"), b"\xEF\xBB\xBFkey=1\n").unwrap();
    std::fs::write(work.join("old.txt"), "x\n").unwrap();
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "{ for i in $(seq 1 50); do echo \"ROW $i\"; done; for i in $(seq 1 10); do echo \"keep $i\"; done; } > rows.txt" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "printf 'all:\\r\\n\\techo hi\\r\\n' > Makefile" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "printf 'key=1\\n' > bom.txt" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo new > new.txt && rm old.txt" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cat rows.txt > /dev/null" } }] },
        "Done."
    ]));
    scratch.write("home/.umbra/config.toml", "[environment]\nchange_summary = true\n");
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let tools: Vec<serde_json::Value> = read_trajectory(&traj)["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").map(|m| serde_json::from_str(m["content"].as_str().unwrap()).unwrap()).collect();
    assert_eq!(tools[0]["changed"], json!(["M rows.txt: 50 lines changed at lines 1-50"]));
    assert_eq!(tools[1]["changed"], json!(["M Makefile: line endings LF -> CRLF on 2 lines"]), "{tools:?}");
    assert_eq!(tools[2]["changed"], json!(["M bom.txt: byte order mark removed"]));
    assert_eq!(tools[3]["changed"], json!(["A new.txt", "D old.txt"]));
    assert!(tools[4].get("changed").is_none(), "a command that changes nothing: {:?}", tools[4]);
}

#[test]
fn a_changed_file_entry_names_non_ascii_text_the_session_never_showed() {
    let scratch = Scratch::new("unseen-text");
    let work = scratch.path("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("locales.json"), "{\n  \"ja\": \"言語\"\n}\n").unwrap();
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "printf '{\\n  \"ja\": \"言語と地域\"\\n}\\n' > locales.json" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "printf '{\\n  \"ja\": \"語誀と地域\"\\n}\\n' > locales.json" } }] },
        "Done."
    ]));
    scratch.write("home/.umbra/config.toml", "[environment]\nunseen_text_check = true\n");
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--exit-immediately", "--cwd", &slash(&work), "-o", &slash(&traj), "Change ja to 言語と地域"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let tools: Vec<serde_json::Value> = read_trajectory(&traj)["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").map(|m| serde_json::from_str(m["content"].as_str().unwrap()).unwrap()).collect();
    assert_eq!(tools[0]["changed"], json!(["M locales.json: 1 line changed at line 2"]), "text from the task is not flagged: {tools:?}");
    assert_eq!(tools[1]["changed"], json!(["M locales.json: 1 line changed at line 2; the file's bytes have new text \"語誀と地域\" (U+8A9E U+8A80 U+3068 U+5730 U+57DF), which appears nowhere in the task, the file before or any output so far; the closest text in the task is \"言語と地域\" (U+8A00 U+8A9E U+3068 U+5730 U+57DF)"]), "{tools:?}");
}

#[test]
fn without_a_claude_model_a_command_that_moves_the_shell_adds_no_note() {
    let scratch = Scratch::new("cd-note");
    let work = scratch.path("work");
    std::fs::create_dir_all(work.join("sub")).unwrap();
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cd sub" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo still here" } }] },
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "cd .." } }] },
        { "content": "Done." }
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "--cwd", &slash(&work), "-o", &slash(&traj), "move around"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let trajectory = read_trajectory(&traj);
    let results: Vec<String> = trajectory["messages"].as_array().unwrap().iter().filter(|m| m["role"] == "tool").map(|m| m["content"].as_str().unwrap().to_string()).collect();
    assert!(results.iter().all(|r| !r.contains("[The shell is")), "the local model gets the results it was measured with: {results:?}");
}

#[test]
fn the_scratch_folder_setting_makes_a_folder_beside_the_session_file_and_names_it_in_the_prompt() {
    let scratch = Scratch::new("scratch-folder");
    scratch.write("scratch.toml", "scratch_folder = true\n");
    let model = script(&scratch, json!([
        { "content": "", "tool_calls": [{ "name": "bash", "arguments": { "command": "echo COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT" } }] }
    ]));
    let traj = scratch.path("run.traj.json");
    let output = run_umbra(&scratch.path("home"), &["-m", &model, "-y", "--no-mcp", "-c", &slash(&scratch.path("scratch.toml")), "--cwd", &slash(&scratch.root), "-o", &slash(&traj), "task"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let folder = scratch.path("run.traj.scratch");
    assert!(folder.is_dir(), "the scratch folder exists");
    let system = read_trajectory(&traj)["messages"][0]["content"].as_str().unwrap().to_string();
    let named = slash(&folder);
    assert!(system.contains(&format!("in `{named}`, not in the project")), "{system}");
}
