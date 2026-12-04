//! Hooks: commands the person configures that Umbra runs at fixed points of the agent loop. These
//! tests run the real binary against scripted model replies with small Node hook programs, and
//! check what the hooks received, what the model was sent and how the session ended.

mod common;

use std::path::Path;
use std::time::Duration;

use common::screen::Screen;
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
/// sides of a comparison are changed the same way. The folder is replaced both as the test made it
/// and in its canonical form, because Umbra may report the canonical one: the long name of a
/// Windows 8.3 short name, or `/private/var` for `/var` on macOS.
/// @param request - one recorded request
/// @param root - the scratch folder
fn normalized(request: &Value, root: &Path) -> String {
    let slashed = regex::Regex::new(r"\\+").unwrap().replace_all(&request.to_string(), "/").to_string();
    let replaced = root_forms(root).iter().fold(slashed, |text, form| text.replace(form.as_str(), "<ROOT>"));
    comparable(&replaced)
}

/// The scratch folder as the test made it and in its canonical form, with every run of slashes or
/// backslashes as one `/` and without the `//?/` prefix Windows puts on a canonical path. The
/// longer form comes first, so a form that ends the other is not replaced in part.
/// @param root - the scratch folder
fn root_forms(root: &Path) -> Vec<String> {
    let as_text = |path: &Path| regex::Regex::new(r"[/\\]+").unwrap().replace_all(&path.to_string_lossy(), "/").trim_start_matches("/?/").to_string();
    let mut forms = vec![as_text(root)];
    if let Ok(canonical) = std::fs::canonicalize(root) {
        forms.push(as_text(&canonical));
    }
    forms.sort_by_key(|form| std::cmp::Reverse(form.len()));
    forms.dedup();
    forms
}

/// Makes a normalized request comparable across builds and checkouts: the path of the Umbra binary
/// that the system prompt names becomes `<UMBRA>`, because the build before hooks and the new build
/// are built into different folders, and every `\r\n` becomes `\n`, because the prompt templates
/// have the line endings of the checkout they were built from.
/// @param text - a normalized request
fn comparable(text: &str) -> String {
    let unix_lines = text.replace("/r/n", "/n");
    regex::Regex::new(r"Its command line is `[^`]*` ").unwrap().replace_all(&unix_lines, "Its command line is `<UMBRA>` ").to_string()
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
    let expected: Vec<String> = std::fs::read_to_string(&golden).unwrap().lines().filter(|l| !l.is_empty()).map(comparable).collect();
    assert_eq!(requests.len(), expected.len(), "the number of requests changed");
    for (index, (sent, before)) in requests.iter().zip(&expected).enumerate() {
        assert_eq!(sent, before, "request {index} differs from the build before hooks");
    }
}

/// The hook program the tests run: it appends its input, with the variables Umbra set, to the log
/// file named by its first argument, then acts as its second argument says.
const HOOK_PROGRAM: &str = r#"
import { appendFileSync, readFileSync } from "node:fs";
const [log, act, extra] = process.argv.slice(2);
const input = JSON.parse(readFileSync(0, "utf8"));
const env = { event: process.env.UMBRA_HOOK_EVENT, changed: process.env.UMBRA_CHANGED_FILES ?? null, project: process.env.UMBRA_PROJECT_DIR };
appendFileSync(log, JSON.stringify({ input, env }) + "\n");
if (act === "deny") console.log(JSON.stringify({ decision: "deny", reason: extra }));
if (act === "feedback") console.log(JSON.stringify({ context: extra }));
if (act === "context") console.log(extra);
if (act === "exit2") { process.stderr.write(extra); process.exit(2); }
if (act === "counted") { process.stderr.write(`${extra} ${input.blocks_so_far}`); process.exit(2); }
if (act === "sleep") { setTimeout(() => {}, Number(extra)); }
"#;

/// A test session with hooks: a scratch folder with a work folder, a fake home and the hook
/// program.
struct HookSession {
    scratch: Scratch,
    work: std::path::PathBuf,
    home: std::path::PathBuf,
    log: std::path::PathBuf,
    program: String,
}

impl HookSession {
    /// Makes the folders and writes the hook program.
    /// @param name - the scratch folder name
    fn new(name: &str) -> Self {
        let scratch = Scratch::new(name);
        let work = scratch.path("work");
        std::fs::create_dir_all(&work).unwrap();
        let home = scratch.path("home");
        let program = slash(&scratch.write("hook.mjs", HOOK_PROGRAM));
        let log = scratch.path("hook-log.jsonl");
        HookSession { scratch, work, home, log, program }
    }

    /// One `[[hooks.<event>]]` table that runs the hook program.
    /// @param event - the event key
    /// @param matcher - extra TOML lines such as `tool = "bash"`
    /// @param act - what the program does
    /// @param extra - the program's third argument
    fn hook(&self, event: &str, matcher: &str, act: &str, extra: &str) -> String {
        format!("[[hooks.{event}]]\nname = \"{event} {act}\"\n{matcher}\nrun = [\"node\", \"{}\", \"{}\", \"{act}\", \"{extra}\"]\n", self.program, slash(&self.log))
    }

    /// Runs Umbra on the replies with the given config in the person's config file, and returns
    /// the process output and the requests the model was sent.
    /// @param config - the text of `~/.umbra/config.toml`
    /// @param replies - the scripted replies
    /// @param flags - more command line flags
    fn run(&self, config: &str, replies: Value, flags: &[&str]) -> (std::process::Output, Vec<Value>) {
        if !config.is_empty() {
            self.scratch.write("home/.umbra/config.toml", config);
        }
        let model = script(&self.scratch, replies);
        let record = self.scratch.path("requests.jsonl");
        let work = slash(&self.work);
        let mut args = vec!["-m", model.as_str(), "-y", "--no-mcp", "--no-skills", "--no-instructions", "--cwd", work.as_str()];
        args.extend(flags);
        args.push("change a.txt");
        let output = run_umbra_with(&self.home, &args, &[("UMBRA_REPLAY_RECORD", &slash(&record))], "");
        (output, recorded_requests(&record))
    }

    /// Every input the hook program received, in order.
    fn inputs(&self) -> Vec<Value> {
        std::fs::read_to_string(&self.log).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()).collect()
    }
}

/// The text of every message of a request, joined.
/// @param request - one recorded request
fn request_text(request: &Value) -> String {
    request.to_string()
}

#[test]
fn hooks_that_match_nothing_leave_the_requests_unchanged() {
    let session = HookSession::new("hooks-nomatch");
    let config = session.hook("pre_tool_use", "tool = \"mcp__nothing__here\"", "deny", "no") + &session.hook("post_tool_use", "paths = [\"*.rs\"]", "feedback", "never");
    let expected = recorded_session("hooks-nomatch-base", "");
    let with_hooks = recorded_session("hooks-nomatch-run", &config);
    assert_eq!(with_hooks, expected);
    assert!(session.inputs().is_empty(), "a hook that matches nothing ran");
}

#[test]
fn a_pre_tool_use_deny_stops_only_the_matching_call_and_tells_the_model_why() {
    let session = HookSession::new("hooks-deny");
    let config = session.hook("pre_tool_use", "tool = \"bash\"\ncommand = \"echo one\"", "deny", "writing a.txt with echo is not allowed");
    let (output, requests) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!session.work.join("a.txt").exists(), "the denied command ran");
    let second = request_text(&requests[1]);
    assert!(second.contains("denied it") && second.contains("writing a.txt with echo is not allowed"), "{second}");
    let inputs = session.inputs();
    assert_eq!(inputs.len(), 1);
    assert_eq!(inputs[0]["input"]["hook_event_name"], "PreToolUse");
    assert_eq!(inputs[0]["input"]["tool_name"], "bash");
    assert_eq!(inputs[0]["input"]["tool_input"]["command"], "echo one > a.txt && cat a.txt");
}

#[test]
fn a_hook_past_its_timeout_is_stopped_and_the_session_goes_on() {
    let session = HookSession::new("hooks-timeout");
    let config = session.hook("pre_tool_use", "tool = \"bash\"
timeout = 1", "sleep", "30000");
    let started = std::time::Instant::now();
    let (output, requests) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(started.elapsed() < std::time::Duration::from_secs(20), "the hook was not stopped at its timeout");
    assert_eq!(requests.len(), 3, "the session did not go on after the timeout");
    assert!(text(&output).contains("timed out after 1 seconds"), "{}", text(&output));
}

#[test]
fn post_tool_use_edit_hooks_run_after_the_edit_tool_and_after_a_command_that_wrote_a_file() {
    let session = HookSession::new("hooks-post");
    let config = session.hook("post_tool_use", "tool = \"edit\"\npaths = [\"*.txt\"]", "feedback", "lint found nothing");
    let (output, requests) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(!request_text(&requests[0]).contains("lint found nothing"), "feedback came before any tool ran");
    assert!(request_text(&requests[1]).contains("lint found nothing"), "the edit hook did not run after the command that wrote a.txt");
    let inputs = session.inputs();
    assert_eq!(inputs.len(), 2, "{inputs:?}");
    assert_eq!(inputs[0]["input"]["tool_name"], "bash");
    assert_eq!(inputs[0]["input"]["tool_response"]["changed_files"], json!(["a.txt"]));
    assert_eq!(inputs[1]["input"]["tool_name"], "edit");
    assert_eq!(inputs[1]["env"]["changed"], "a.txt");
}

#[test]
fn a_post_tool_use_check_that_exits_with_2_is_reported_as_a_failed_project_check() {
    let session = HookSession::new("hooks-post-exit2");
    let config = session.hook("post_tool_use", "tool = \"edit\"", "exit2", "tag LED is not lower case");
    let (output, requests) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let after = request_text(&requests[1]);
    assert!(after.contains("is a check this project runs after this call. The check failed with exit code 2"), "{after}");
    assert!(after.contains("tag LED is not lower case"), "{after}");
}

#[test]
fn a_pre_tool_use_edit_hook_does_not_run_for_a_command() {
    let session = HookSession::new("hooks-pre-edit");
    let config = session.hook("pre_tool_use", "tool = \"edit\"", "feedback", "pre edit");
    let (output, _) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    let inputs = session.inputs();
    assert_eq!(inputs.len(), 1, "{inputs:?}");
    assert_eq!(inputs[0]["input"]["tool_name"], "edit");
}

#[test]
fn a_stop_hook_that_repeats_itself_holds_the_turn_open_once() {
    let session = HookSession::new("hooks-stop-same");
    let config = session.hook("stop", "", "exit2", "tests fail");
    let replies = json!(["Done.", "Done again.", "Third reply."]);
    let (output, requests) = session.run(&config, replies, &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(requests.len(), 2, "the same feedback twice with no tool call between must end the turn");
    assert!(request_text(&requests[1]).contains("tests fail"));
}

#[test]
fn stop_hooks_hold_a_turn_open_at_most_max_stop_blocks_times() {
    let session = HookSession::new("hooks-stop-cap");
    let config = format!("[hooks]\nmax_stop_blocks = 2\n\n{}", session.hook("stop", "", "counted", "block"));
    let replies = json!(["One.", "Two.", "Three.", "Four."]);
    let (output, requests) = session.run(&config, replies, &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(requests.len(), 3, "two blocks, then the turn ends");
    assert_eq!(session.inputs().len(), 3);
    assert!(text(&output).contains("max_stop_blocks"), "{}", text(&output));
}

#[test]
fn project_hooks_do_not_run_without_approval_when_nobody_can_be_asked() {
    let session = HookSession::new("hooks-trust");
    std::fs::create_dir_all(session.work.join(".git")).unwrap();
    let project = session.hook("session_start", "", "context", "project context");
    session.scratch.write("work/.umbra/config.toml", &project);
    let (output, requests) = session.run("", json!(["Nothing to do."]), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(session.inputs().is_empty(), "an unapproved project hook ran");
    assert!(text(&output).contains("umbra hooks trust"), "{}", text(&output));
    assert!(!request_text(&requests[0]).contains("project context"));
    let (output, requests) = session.run("", json!(["Nothing to do."]), &["--trust-project-hooks"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(session.inputs().len(), 1);
    assert!(request_text(requests.last().unwrap()).contains("project context"));
}

/// Starts Umbra in the fullscreen view in a work folder that has a project hook on `session_start`,
/// types a task, answers the approval question that comes before the session starts, and returns the session's hook inputs and the screen output.
/// @param name - the scratch folder name
/// @param answer - the line typed at the question: `y` or empty
fn terminal_approval(name: &str, answer: &str) -> (Vec<Value>, String) {
    let session = HookSession::new(name);
    std::fs::create_dir_all(session.work.join(".git")).unwrap();
    session.scratch.write("work/.umbra/config.toml", &session.hook("session_start", "", "context", "project context"));
    let model = script(&session.scratch, json!(["Nothing to do."]));
    let work = slash(&session.work);
    let mut screen = Screen::start(&session.home, &["-m", &model, "-y", "--no-mcp", "--no-skills", "--no-instructions", "--cwd", &work], &[], (100, 32));
    screen.wait_for("❯");
    screen.type_line("hello");
    let started = std::time::Instant::now();
    while !screen.output().contains("Run these hooks?") {
        assert!(started.elapsed() < Duration::from_secs(15), "the approval question was not shown: {}", screen.output());
        std::thread::sleep(Duration::from_millis(100));
    }
    assert!(session.inputs().is_empty(), "the project hook ran before the question was answered");
    screen.type_line(answer);
    screen.wait_for("Nothing to do.");
    let (output, _) = screen.finish(Duration::from_secs(10));
    (session.inputs(), output)
}

#[test]
fn a_project_hook_in_the_terminal_runs_only_after_the_person_says_yes() {
    let (skipped, output) = terminal_approval("hooks-terminal-skip", "");
    assert!(skipped.is_empty(), "the project hook ran after the question was skipped: {output}");
    let (approved, output) = terminal_approval("hooks-terminal-yes", "y");
    assert_eq!(approved.len(), 1, "the approved project hook did not run once: {output}");
}

#[test]
fn no_hooks_turns_every_hook_off() {
    let session = HookSession::new("hooks-off");
    let config = session.hook("pre_tool_use", "tool = \"bash\"", "deny", "no");
    let (output, _) = session.run(&config, request_test_replies(), &["--no-hooks"]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert!(session.inputs().is_empty());
    assert!(session.work.join("a.txt").exists());
}

#[test]
fn a_post_tool_use_hook_that_rewrites_the_file_is_reported_to_the_model() {
    let session = HookSession::new("hooks-formatter");
    let formatter = slash(&session.scratch.write("fmt.mjs", "import { readFileSync, writeFileSync } from 'node:fs';\nconst input = JSON.parse(readFileSync(0, 'utf8'));\nconst file = process.env.UMBRA_PROJECT_DIR + '/' + input.tool_input.path;\nwriteFileSync(file, readFileSync(file, 'utf8').toUpperCase());\n"));
    let config = format!("[[hooks.post_tool_use]]\nname = \"formatter\"\ntool = \"edit\"\nrun = [\"node\", \"{formatter}\"]\n");
    std::fs::create_dir_all(session.work.join(".git")).unwrap();
    let (output, requests) = session.run(&config, request_test_replies(), &[]);
    assert_eq!(output.status.code(), Some(0), "{}", text(&output));
    assert_eq!(std::fs::read_to_string(session.work.join("a.txt")).unwrap().trim(), "TWO", "{}", text(&output));
    let third = request_text(&requests[2]);
    assert!(third.contains("After this call a hook changed a.txt"), "{third}");
}
