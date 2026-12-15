//! Hooks: commands the person configures that Umbra runs at fixed points of the agent loop. The
//! `HookRunner` holds a session's hooks with their matchers compiled, runs the ones that match an
//! event, records every run, and returns what Umbra should do. A session with no hooks has an
//! empty runner and every call returns at once without starting a process.

pub mod cli_service;
pub mod events;
pub mod matcher;
pub mod persistent;
pub mod protocol;
pub mod render;
pub mod runner;
pub mod setup;
pub mod trust;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::models::hook::{HookAnswer, HookEvent, HookRun, HookRunRecord, HookSpec, HooksConfig};
use crate::repositories::hook_repository::append_records;
use matcher::{CompiledMatcher, MatchSubject};
use persistent::PersistentHook;
use protocol::{read_answer, RawOutcome};
use runner::{build_command, finish, start, start_background, Launch, Started};

/// One hook with its matchers compiled.
struct ActiveHook {
    spec: HookSpec,
    matcher: CompiledMatcher,
}

/// What stays the same for a whole session, sent in every hook's input.
#[derive(Debug, Clone, Default)]
pub struct HookSession {
    pub session_id: String,
    pub project_dir: PathBuf,
    pub transcript_path: PathBuf,
    /// `terminal`, `print` or `acp`.
    pub run_mode: String,
}

/// One hook's answer to an event, with the hook's name and exit code.
#[derive(Debug, Clone)]
pub struct Answered {
    pub name: String,
    pub exit_code: Option<i32>,
    pub answer: HookAnswer,
}

/// A session's hooks and the state they keep between events.
pub struct HookRunner {
    hooks: Vec<ActiveHook>,
    config: HooksConfig,
    session: HookSession,
    launch: Launch,
    persistent: BTreeMap<usize, PersistentHook>,
    /// The permission mode and model now, sent in each input.
    state: (String, String),
    /// Records since the agent last took them, to attach to the message they relate to.
    records: Vec<HookRunRecord>,
    /// Lines to show the person, since the agent last took them.
    notices: Vec<String>,
    /// Set when a hook asked to end the session, with its reason.
    end_request: Option<String>,
    /// How many cut outputs were saved, for their file names.
    spills: u32,
    /// Each hook's last feedback in this turn.
    last_feedback: BTreeMap<String, String>,
    stop: events::StopState,
    /// How many hook runs this session made, and how many failed.
    counts: (u32, u32),
    /// Each file that defines hooks, with its content when the session started.
    sources: Vec<(PathBuf, Option<Vec<u8>>)>,
    /// While a sub agent holds the runner: its number and agent, sent as `agent` in the input of
    /// each of its tool calls.
    pub agent: Option<serde_json::Value>,
}

impl HookRunner {
    /// A runner with no hooks: every event returns at once.
    pub fn empty() -> Self {
        HookRunner::with_parts(HooksConfig::default(), HookSession::default(), Launch::default())
    }

    /// A runner with no hooks yet and the given settings.
    /// @param config - the `[hooks]` settings
    /// @param session - what every input carries
    /// @param launch - the folder, environment and shell hooks run with
    fn with_parts(config: HooksConfig, session: HookSession, launch: Launch) -> Self {
        HookRunner { hooks: Vec::new(), config, session, launch, persistent: BTreeMap::new(), state: Default::default(), records: Vec::new(), notices: Vec::new(), end_request: None, spills: 0, last_feedback: BTreeMap::new(), stop: Default::default(), counts: (0, 0), sources: Vec::new(), agent: None }
    }

    /// Builds the runner for a session: compiles every hook's matchers and checks that each
    /// program exists. A hook with a bad pattern is reported and left off; a program that cannot
    /// be found is reported once.
    /// @param hooks - the trusted hooks
    /// @param config - the `[hooks]` settings
    /// @param session - what every input carries
    /// @param launch - the folder, environment and shell hooks run with
    pub fn new(hooks: Vec<HookSpec>, config: HooksConfig, session: HookSession, launch: Launch) -> Self {
        let mut runner = HookRunner::with_parts(config, session, launch);
        if !runner.config.enabled {
            return runner;
        }
        for spec in &hooks {
            if !runner.sources.iter().any(|(p, _)| *p == spec.source) {
                runner.sources.push((spec.source.clone(), std::fs::read(&spec.source).ok()));
            }
        }
        for spec in hooks {
            match CompiledMatcher::compile(&spec) {
                Ok(matcher) => {
                    runner.check_program(&spec);
                    runner.hooks.push(ActiveHook { spec, matcher });
                }
                Err(problem) => runner.notices.push(format!("hook \"{}\" in {} is off: {problem}", spec.name, spec.source.display())),
            }
        }
        runner
    }

    /// Reports a list hook whose program is not on PATH, or is the Microsoft Store python stub.
    /// @param spec - the hook
    fn check_program(&mut self, spec: &HookSpec) {
        let HookRun::Args(args) = &spec.run else { return };
        match runner::resolve_program(&args[0], &self.launch.cwd) {
            None => self.notices.push(format!("hook \"{}\" in {}: the command `{}` was not found on PATH, so the hook will fail when it runs", spec.name, spec.source.display(), args[0])),
            Some(path) if runner::is_store_python_stub(&path) => self.notices.push(format!("hook \"{}\": `{}` is the Microsoft Store stub ({}), which does not run Python; install Python or give its full path", spec.name, args[0], path.display())),
            Some(_) => {}
        }
    }

    /// Adds a line to show the person, such as a problem found while loading hooks.
    /// @param text - the line
    pub fn add_notice(&mut self, text: String) {
        self.notices.push(text);
    }

    /// The text `/hooks` shows: each hook with its matcher and command, and the runs and failures
    /// of this session.
    pub fn summary(&self) -> String {
        if self.hooks.is_empty() {
            return "This session has no hooks.".into();
        }
        let lines: Vec<String> = self.hooks.iter().map(|h| format!("{} \"{}\"{}: {}", h.spec.event.key(), h.spec.name, trust::matcher_text(&h.spec), trust::run_text(&h.spec.run))).collect();
        format!("{}
{} hook runs in this session, {} failed.", lines.join("
"), self.counts.0, self.counts.1)
    }

    /// True when the session has no hooks.
    pub fn is_empty(&self) -> bool {
        self.hooks.is_empty()
    }

    /// True when at least one hook is configured for the event.
    /// @param event - the event
    pub fn has(&self, event: HookEvent) -> bool {
        self.hooks.iter().any(|h| h.spec.event == event)
    }

    /// Every hook of the session, for `/hooks`.
    pub fn specs(&self) -> Vec<&HookSpec> {
        self.hooks.iter().map(|h| &h.spec).collect()
    }

    /// True when the file is a config file that defines this session's hooks.
    /// @param path - the file
    pub fn defines_hooks(&self, path: &Path) -> bool {
        let canonical = |p: &Path| std::fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf());
        let target = canonical(path);
        self.hooks.iter().any(|h| canonical(&h.spec.source) == target)
    }

    /// The files that define hooks whose content changed since the session started. Each change
    /// is reported once.
    pub fn changed_sources(&mut self) -> Vec<PathBuf> {
        let mut changed = Vec::new();
        for (path, content) in self.sources.iter_mut() {
            let now = std::fs::read(&*path).ok();
            if now != *content {
                changed.push(path.clone());
                *content = now;
            }
        }
        changed
    }

    /// Sets the permission mode and model the next inputs carry.
    /// @param mode - the permission mode
    /// @param model - the `provider/model` string
    pub fn set_state(&mut self, mode: &str, model: &str) {
        self.state = (mode.to_string(), model.to_string());
    }

    /// Adds variables to every later hook's environment.
    /// @param env - the variables
    pub fn add_env(&mut self, env: &BTreeMap<String, String>) {
        self.launch.env.extend(env.iter().map(|(k, v)| (k.clone(), v.clone())));
    }

    /// Takes the records made since the last call.
    pub fn take_records(&mut self) -> Vec<HookRunRecord> {
        std::mem::take(&mut self.records)
    }

    /// Takes the lines to show the person since the last call.
    pub fn take_notices(&mut self) -> Vec<String> {
        std::mem::take(&mut self.notices)
    }

    /// Takes the reason a hook gave for ending the session, if one asked.
    pub fn take_end_request(&mut self) -> Option<String> {
        self.end_request.take()
    }

    /// The most hook text one event adds.
    pub fn output_limit(&self) -> usize {
        self.config.output_limit_chars.max(200)
    }

    /// Where the session's hook records and saved outputs go: next to its trajectory.
    fn records_file(&self) -> PathBuf {
        self.session.transcript_path.with_extension("hooks.jsonl")
    }

    /// The spill settings for the next cut output.
    pub fn next_spill(&mut self) -> render::Spill {
        self.spills += 1;
        render::Spill { dir: self.session.transcript_path.with_extension("hooks"), number: self.spills }
    }

    /// Runs the hooks of an event that match, all at the same time, and returns their answers in
    /// configuration order. Background hooks are started and not waited for. Every run is
    /// recorded, and every failure and warning becomes a notice.
    /// @param event - the event
    /// @param subject - what the matchers look at
    /// @param extra - the event's own input fields
    /// @param changed - the files the event concerns, for `UMBRA_CHANGED_FILES`
    pub fn run_event(&mut self, event: HookEvent, subject: &MatchSubject, extra: Value, changed: &[String]) -> Vec<Answered> {
        let matching: Vec<usize> = self.hooks.iter().enumerate().filter(|(_, h)| h.spec.event == event && h.matcher.matches(subject)).map(|(i, _)| i).collect();
        let matching = first_of_each_run(&self.hooks, matching);
        if matching.is_empty() {
            return Vec::new();
        }
        let env = self.event_env(event, changed);
        let first_record = self.records.len();
        let mut pending: Vec<(usize, Instant, Result<Started, String>)> = Vec::new();
        let mut answered: Vec<(usize, Answered)> = Vec::new();
        for &index in &matching {
            let input = self.input_line(event, index, &extra);
            let spec = &self.hooks[index].spec;
            if spec.persistent {
                continue;
            }
            let command = build_command(&spec.run, &Launch { env: env.clone(), ..self.launch.clone() });
            if spec.background {
                let started = command.and_then(|c| start_background(c, input, Duration::from_secs(spec.timeout)));
                self.record_background(event, index, started.err());
                continue;
            }
            pending.push((index, Instant::now(), command.and_then(|c| start(c, input))));
        }
        let persistent: Vec<usize> = matching.iter().copied().filter(|&i| self.hooks[i].spec.persistent && !self.hooks[i].spec.background).collect();
        for index in persistent {
            let at = Instant::now();
            let raw = self.ask_persistent(index, event, &extra, &env);
            answered.push((index, self.conclude(event, index, raw, Vec::new(), at)));
        }
        for (index, at, started) in pending {
            let timeout = Duration::from_secs(self.hooks[index].spec.timeout);
            let (raw, warnings) = match started {
                Ok(started) => finish(started, timeout),
                Err(failure) => (RawOutcome { failure: Some(failure), ..Default::default() }, Vec::new()),
            };
            answered.push((index, self.conclude(event, index, raw, warnings, at)));
        }
        answered.sort_by_key(|(index, _)| *index);
        append_records(&self.records_file(), &self.records[first_record..]);
        answered.into_iter().map(|(_, a)| a).collect()
    }

    /// The JSON line one hook gets for an event: the fields every event has, the hook's name, and
    /// the event's own fields.
    /// @param event - the event
    /// @param index - the hook
    /// @param extra - the event's own fields
    fn input_line(&self, event: HookEvent, index: usize, extra: &Value) -> String {
        let mut input = json!({
            "hook_event_name": event.wire_name(),
            "hook_name": self.hooks[index].spec.name,
            "session_id": self.session.session_id,
            "cwd": native(&self.launch.cwd),
            "project_dir": native(&self.session.project_dir),
            "transcript_path": native(&self.session.transcript_path),
            "run_mode": self.session.run_mode,
            "permission_mode": self.state.0,
            "model": self.state.1,
            "umbra_version": env!("CARGO_PKG_VERSION"),
        });
        if let (Some(map), Some(more)) = (input.as_object_mut(), extra.as_object()) {
            map.extend(more.iter().map(|(k, v)| (k.clone(), v.clone())));
        }
        input.to_string() + "\n"
    }

    /// The environment of the hooks of one event: the session's, the event name, the project
    /// folder and, when the event concerns files, the changed files quoted for the shell.
    /// @param event - the event
    /// @param changed - the files the event concerns
    fn event_env(&self, event: HookEvent, changed: &[String]) -> BTreeMap<String, String> {
        let mut env = self.launch.env.clone();
        env.extend(crate::services::control_service::env_vars());
        env.insert("UMBRA_HOOK_EVENT".into(), event.key().into());
        env.insert("UMBRA_PROJECT_DIR".into(), native(&self.session.project_dir));
        env.insert("PYTHONUTF8".into(), "1".into());
        if !changed.is_empty() {
            env.insert("UMBRA_CHANGED_FILES".into(), changed.iter().map(|p| shell_quote(p)).collect::<Vec<_>>().join(" "));
        }
        env
    }

    /// Sends an event to a persistent hook, starting its process the first time. A process that
    /// fails to answer is killed, and the next event starts a new one.
    /// @param index - the hook
    /// @param event - the event
    /// @param extra - the event's own fields
    /// @param env - the environment for a new process
    fn ask_persistent(&mut self, index: usize, event: HookEvent, extra: &Value, env: &BTreeMap<String, String>) -> RawOutcome {
        let input = self.input_line(event, index, extra);
        if !self.persistent.contains_key(&index) {
            let spec = &self.hooks[index].spec;
            let started = build_command(&spec.run, &Launch { env: env.clone(), ..self.launch.clone() }).and_then(PersistentHook::start);
            match started {
                Ok(process) => {
                    self.persistent.insert(index, process);
                }
                Err(failure) => return RawOutcome { failure: Some(failure), ..Default::default() },
            }
        }
        let timeout = Duration::from_secs(self.hooks[index].spec.timeout);
        let process = self.persistent.get_mut(&index).expect("started above");
        let raw = process.ask(input.trim_end(), timeout);
        if raw.failure.is_some() {
            if let Some(mut dead) = self.persistent.remove(&index) {
                dead.kill();
            }
        }
        raw
    }

    /// Reads one hook's answer, records the run, and turns its failure, warnings, message and
    /// request to end the session into notices.
    /// @param event - the event
    /// @param index - the hook
    /// @param raw - what the process produced
    /// @param warnings - warnings from reading the process
    /// @param at - when the hook was started
    fn conclude(&mut self, event: HookEvent, index: usize, raw: RawOutcome, warnings: Vec<String>, at: Instant) -> Answered {
        let spec = self.hooks[index].spec.clone();
        let mut answer = read_answer(event, &spec.name, &raw, spec.on_error);
        answer.warnings.splice(0..0, warnings);
        let name = spec.name.clone();
        self.notice_answer(event, &name, &answer);
        let record = HookRunRecord { event: event.key().into(), hook: name.clone(), source: spec.source.display().to_string(), duration_ms: at.elapsed().as_millis() as u64, exit_code: raw.exit_code, decision: decision_word(&answer), warnings: answer.warnings.clone(), error: answer.error.clone(), stdout: clip(&raw.stdout), stderr: clip(&raw.stderr), at: crate::services::agent_service::now_seconds() };
        self.records.push(record);
        self.counts.0 += 1;
        self.counts.1 += u32::from(answer.error.is_some());
        if answer.end_session {
            self.end_request = Some(answer.reason.clone().unwrap_or_else(|| format!("the hook \"{name}\" ended the session")));
        }
        Answered { name, exit_code: raw.exit_code, answer }
    }

    /// Adds the notices for one answer: its error, its warnings and its message.
    /// @param event - the event
    /// @param name - the hook's name
    /// @param answer - its answer
    fn notice_answer(&mut self, event: HookEvent, name: &str, answer: &HookAnswer) {
        if let Some(error) = &answer.error {
            let effect = if answer.decision.is_some() { "it was treated as a block" } else { "the session continues" };
            self.notices.push(format!("hook \"{name}\" ({}) {error}; {effect}", event.key()));
        }
        for warning in &answer.warnings {
            self.notices.push(format!("hook \"{name}\" ({}): {warning}", event.key()));
        }
        if let Some(message) = &answer.message {
            self.notices.push(format!("hook \"{name}\": {message}"));
        }
    }

    /// Records a background hook that was started, or could not be.
    /// @param event - the event
    /// @param index - the hook
    /// @param failure - why it did not start, if it did not
    fn record_background(&mut self, event: HookEvent, index: usize, failure: Option<String>) {
        let spec = &self.hooks[index].spec;
        if let Some(failure) = &failure {
            self.notices.push(format!("hook \"{}\" ({}) {failure}; the session continues", spec.name, event.key()));
        }
        let record = HookRunRecord { event: event.key().into(), hook: spec.name.clone(), source: spec.source.display().to_string(), decision: "background".into(), error: failure, at: crate::services::agent_service::now_seconds(), ..Default::default() };
        self.records.push(record);
    }

    /// Stops every persistent hook process.
    pub fn close(&mut self) {
        for (_, mut process) in std::mem::take(&mut self.persistent) {
            process.kill();
        }
    }
}

impl Drop for HookRunner {
    /// Stops the persistent hook processes when the session ends.
    fn drop(&mut self) {
        self.close();
    }
}

/// The word recorded for what an answer asked.
/// @param answer - the answer
fn decision_word(answer: &HookAnswer) -> String {
    if let Some(decision) = answer.decision {
        return serde_json::to_value(decision).ok().and_then(|v| v.as_str().map(String::from)).unwrap_or_default();
    }
    let word = if answer.error.is_some() {
        "error"
    } else if answer.updated_input.is_some() || answer.updated_output.is_some() {
        "update"
    } else if answer.context.is_some() || answer.plain_text.is_some() {
        "context"
    } else {
        "none"
    };
    word.into()
}

/// The first 2,000 characters of a hook's output, for the record.
/// @param text - the output
fn clip(text: &str) -> String {
    text.chars().take(2000).collect()
}

/// A path in the form the operating system uses: on Windows `C:\...`.
/// @param path - the path
pub fn native(path: &Path) -> String {
    let text = path.to_string_lossy().to_string();
    let text = text.strip_prefix(r"\\?\").unwrap_or(&text).to_string();
    if cfg!(windows) { text.replace('/', "\\") } else { text }
}

/// Quotes a path for a POSIX shell when it holds anything but plain characters.
/// @param path - the path
fn shell_quote(path: &str) -> String {
    if path.chars().all(|c| c.is_ascii_alphanumeric() || "/._-:\\".contains(c)) { path.to_string() } else { format!("'{}'", path.replace('\'', "'\\''")) }
}

/// Keeps the first of the matching hooks that run the same program, so two hooks with the same
/// `run` that match one event start the program once.
/// @param hooks - every hook of the session
/// @param matching - the indexes of the hooks that match, in configuration order
fn first_of_each_run(hooks: &[ActiveHook], matching: Vec<usize>) -> Vec<usize> {
    let mut kept: Vec<usize> = Vec::new();
    for index in matching {
        if !kept.iter().any(|&k| hooks[k].spec.run == hooks[index].spec.run) {
            kept.push(index);
        }
    }
    kept
}
