//! Anonymous usage statistics, sent to Umbra's GA4 property through the Measurement Protocol in
//! the form of telemetry contract v2 (`docs/telemetry-contract-v2.json`).
//!
//! | Module | What it holds |
//! |---|---|
//! | `permission` | whether this process sends: `UMBRA_TELEMETRY`, `CI`, evals, cargo, the config |
//! | `payload` | the events and the request bodies |
//! | `sender` | posting, and the spool that keeps what could not be posted |
//! | `features` | the fixed lists of feature names and how a tool result is judged |
//!
//! The process starts telemetry once, counts uses while it runs, and posts what it counted when it
//! ends, waiting at most two seconds. A worker thread posts the opening events, the spools earlier
//! processes left, and what a long session counted every 20 minutes. Nothing is collected about
//! content: no prompt, path, file name, project name or message text.

pub mod features;
pub mod payload;
pub mod permission;
pub mod sender;

use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use crate::models::telemetry::{Breadcrumb, Category, ErrorKind, Launch, Tally};
use crate::repositories::telemetry_repository::{claim_leftovers, client_id, mark_crash, read_breadcrumb, take_crash_mark, telemetry_folder, write_breadcrumb, write_spool};
use payload::{app_close_event, app_crash_event, app_open_event, install_age, make_bodies, now_micros, tally_events, url_for, Context, ENDPOINT};
use permission::{Environment, Mode, ENV_URL};
use sender::{claim_and_drain, drain, HttpTransport, Target};

/// How often a long session posts what it counted.
const FLUSH_EVERY: Duration = Duration::from_secs(20 * 60);
/// The longest the process waits for its closing request when it ends.
const FINISH_WAIT: Duration = Duration::from_secs(2);
/// The breadcrumb file is written at most this often.
const BREADCRUMB_EVERY: Duration = Duration::from_secs(1);

/// The line printed the first time Umbra runs with usage statistics on.
pub const FIRST_RUN_NOTICE: &str = "umbra: Umbra sends anonymous usage statistics (which commands and tools are used, and their errors; never prompts, code, paths or file names). Turn them off with telemetry.enabled = false in ~/.umbra/config.toml or UMBRA_TELEMETRY=off.";

/// What the worker thread is asked to do.
enum Job {
    /// Post a spool file, then say so and stop.
    Finish(PathBuf, mpsc::Sender<()>),
}

/// The telemetry of this process.
struct Telemetry {
    folder: PathBuf,
    context: Context,
    started: Instant,
    panel: &'static str,
    tally: Mutex<Tally>,
    crumb: Mutex<(Breadcrumb, Option<Instant>)>,
    jobs: Mutex<Option<mpsc::Sender<Job>>>,
}

/// The telemetry of this process, once `start` turned it on.
static TELEMETRY: OnceLock<Telemetry> = OnceLock::new();

/// Turns telemetry on for this process when the environment and the config allow it, prints the
/// first run notice, queues `app_crash` for a crash an earlier process left and `app_open` for
/// this one, and counts the command. Does nothing when telemetry is off.
/// @param launch - how Umbra was started
/// @param command - the subcommand, from the fixed list in `features`
/// @param config_enabled - the value of `telemetry.enabled` in the config files
pub fn start(launch: Launch, command: &'static str, config_enabled: bool) {
    let mode = permission::decide(&Environment::read(), config_enabled);
    if mode == Mode::Off || TELEMETRY.get().is_some() {
        return;
    }
    let folder = telemetry_folder();
    let (id, made, first_run) = client_id(&folder);
    if first_run {
        eprintln!("{FIRST_RUN_NOTICE}");
    }
    let session_id = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let context = Context { client_id: id, session_id, version: env!("CARGO_PKG_VERSION").to_string(), debug: mode == Mode::Debug };
    let mut opening = Vec::new();
    if take_crash_mark(&folder) {
        opening.push(app_crash_event(&read_breadcrumb(&folder)));
    }
    let days = SystemTime::now().duration_since(made).map(|d| d.as_secs() / 86_400).unwrap_or(0);
    opening.push(app_open_event(launch, install_age(days)));
    let first = write_spool(&folder, &make_bodies(&context, &opening, now_micros()));
    let target = make_target(&folder, mode);
    let telemetry = Telemetry { folder, context, started: Instant::now(), panel: launch.name(), tally: Mutex::default(), crumb: Mutex::default(), jobs: Mutex::new(Some(start_worker(target, first))) };
    if TELEMETRY.set(telemetry).is_ok() {
        install_panic_hook();
        started(Category::Command, command);
        used(Category::Command, command, None);
    }
}

/// Where bodies go: `UMBRA_TELEMETRY_URL` when it is set, else GA4.
/// @param folder - the telemetry folder
/// @param mode - on or debug
fn make_target(folder: &std::path::Path, mode: Mode) -> Target {
    let base = std::env::var(ENV_URL).ok().filter(|u| !u.is_empty()).unwrap_or_else(|| ENDPOINT.to_string());
    Target { url: url_for(&base), folder: folder.to_path_buf(), debug: mode == Mode::Debug, transport: Box::new(HttpTransport) }
}

/// Starts the worker thread: it posts the opening spool, then the spools earlier processes left,
/// then waits for jobs, posting what the session counted every 20 minutes.
/// @param target - where bodies go
/// @param first - the opening spool
fn start_worker(target: Target, first: Option<PathBuf>) -> mpsc::Sender<Job> {
    let (sender, jobs) = mpsc::channel();
    let _ = std::thread::Builder::new().name("telemetry".into()).spawn(move || {
        if let Some(file) = first {
            claim_and_drain(&target, &file);
        }
        for file in claim_leftovers(&target.folder) {
            drain(&target, &file);
        }
        run_jobs(&target, &jobs);
    });
    sender
}

/// Runs the worker's jobs until the process finishes.
/// @param target - where bodies go
/// @param jobs - the queue of jobs
fn run_jobs(target: &Target, jobs: &Receiver<Job>) {
    loop {
        match jobs.recv_timeout(FLUSH_EVERY) {
            Ok(Job::Finish(file, done)) => {
                claim_and_drain(target, &file);
                let _ = done.send(());
                return;
            }
            Err(RecvTimeoutError::Timeout) => {
                if let Some(file) = spool_tally(Vec::new()) {
                    claim_and_drain(target, &file);
                }
            }
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// Writes what was counted since the last send, after `extra` events, to a new spool file.
/// @param extra - events to put first
fn spool_tally(mut extra: Vec<serde_json::Value>) -> Option<PathBuf> {
    let telemetry = TELEMETRY.get()?;
    let tally = std::mem::take(&mut *telemetry.tally.lock().unwrap_or_else(|e| e.into_inner()));
    extra.extend(tally_events(&tally));
    write_spool(&telemetry.folder, &make_bodies(&telemetry.context, &extra, now_micros()))
}

/// Notes that a feature started, in the breadcrumb a crash leaves behind. The file is written at
/// most once a second.
/// @param category - the feature's group
/// @param feature - the feature name from a fixed list in `features`
pub fn started(category: Category, feature: &'static str) {
    let Some(telemetry) = TELEMETRY.get() else { return };
    let mut crumb = telemetry.crumb.lock().unwrap_or_else(|e| e.into_inner());
    crumb.0 = Breadcrumb { feature: feature.into(), category: category.name().into(), panel: telemetry.panel.into() };
    if crumb.1.is_none_or(|at| at.elapsed() >= BREADCRUMB_EVERY) {
        write_breadcrumb(&telemetry.folder, &crumb.0);
        crumb.1 = Some(Instant::now());
    }
}

/// Counts one use of a feature, and its failure when it failed.
/// @param category - the feature's group
/// @param feature - the feature name from a fixed list in `features`
/// @param error - why it failed, or None when it worked or was cancelled
pub fn used(category: Category, feature: &'static str, error: Option<ErrorKind>) {
    let Some(telemetry) = TELEMETRY.get() else { return };
    let mut tally = telemetry.tally.lock().unwrap_or_else(|e| e.into_inner());
    let counts = tally.entry((category, feature)).or_default();
    counts.uses += 1;
    if let Some(kind) = error {
        counts.errors += 1;
        *counts.kinds.entry(kind).or_default() += 1;
    }
}

/// Posts what this process counted and `app_close`, waiting at most two seconds. What is not
/// posted by then stays in the spool for the next start. Called once, as the process ends.
pub fn finish() {
    let Some(telemetry) = TELEMETRY.get() else { return };
    let Some(jobs) = telemetry.jobs.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
    let engaged = telemetry.started.elapsed().as_millis() as i64;
    let Some(file) = spool_tally(vec![app_close_event(engaged)]) else { return };
    let (done, finished) = mpsc::channel();
    if jobs.send(Job::Finish(file, done)).is_ok() {
        let _ = finished.recv_timeout(FINISH_WAIT);
    }
}

/// Installs a panic hook that writes the breadcrumb and the crash mark, so the next start sends
/// `app_crash` naming the last feature. The hook that was there before still runs.
fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        if let Some(telemetry) = TELEMETRY.get() {
            if let Ok(crumb) = telemetry.crumb.try_lock() {
                write_breadcrumb(&telemetry.folder, &crumb.0);
            }
            mark_crash(&telemetry.folder);
        }
        previous(info);
    }));
}
