//! Persistent hooks: one process per session that reads one JSON line per event on stdin and
//! answers with one JSON line on stdout. The answer line is the same flat object as a one shot
//! hook's, with `exit_code` added for a block that has no JSON decision. A line that does not
//! arrive within the timeout is a hook error: the process is killed and a new one is started at
//! the next event.

use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::Value;

use super::protocol::RawOutcome;
use crate::utils::interrupt;
use crate::utils::process::{kill_tree, own_process_group, ProcessJob};

/// A running persistent hook.
pub struct PersistentHook {
    child: Child,
    job: Option<ProcessJob>,
    stdin: ChildStdin,
    lines: mpsc::Receiver<String>,
    stderr: mpsc::Receiver<String>,
}

impl PersistentHook {
    /// Starts the process with piped stdin, stdout and stderr. Its stdout is read line by line on
    /// a thread of its own.
    /// @param command - the built command
    pub fn start(mut command: Command) -> Result<Self, String> {
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        own_process_group(&mut command);
        let mut child = command.spawn().map_err(|e| format!("could not start: {e}"))?;
        let job = ProcessJob::track(&child);
        let stdin = child.stdin.take().ok_or("no stdin")?;
        let lines = read_lines(child.stdout.take());
        let stderr = read_lines(child.stderr.take());
        Ok(PersistentHook { child, job, stdin, lines, stderr })
    }

    /// Sends one event and waits for the answer line, at most `timeout`. Ctrl+C stops the wait.
    /// @param input - the event's JSON, on one line
    /// @param timeout - how long the answer may take
    pub fn ask(&mut self, input: &str, timeout: Duration) -> RawOutcome {
        if let Err(error) = writeln!(self.stdin, "{input}").and_then(|_| self.stdin.flush()) {
            return RawOutcome { failure: Some(format!("could not write to the persistent hook: {error}")), ..Default::default() };
        }
        let started = Instant::now();
        loop {
            match self.lines.recv_timeout(Duration::from_millis(50)) {
                Ok(line) if line.trim().is_empty() => continue,
                Ok(line) => return answer_from_line(&line, self.drain_stderr()),
                Err(mpsc::RecvTimeoutError::Disconnected) => return RawOutcome { failure: Some(format!("the persistent hook exited{}", stderr_note(&self.drain_stderr()))), ..Default::default() },
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if interrupt::is_pending() {
                return RawOutcome { failure: Some("was stopped by Ctrl+C".into()), ..Default::default() };
            }
            if started.elapsed() >= timeout {
                return RawOutcome { failure: Some(format!("timed out: no answer line within {} seconds", timeout.as_secs())), ..Default::default() };
            }
        }
    }

    /// The process id, for the record.
    pub fn id(&self) -> u32 {
        self.child.id()
    }

    /// Takes whatever the process wrote to stderr so far.
    fn drain_stderr(&self) -> String {
        self.stderr.try_iter().collect::<Vec<_>>().join("\n")
    }

    /// Kills the process and everything it started.
    pub fn kill(&mut self) {
        if let Some(job) = &self.job {
            job.kill();
        }
        kill_tree(&mut self.child);
    }
}

/// Reads a pipe line by line on its own thread.
/// @param pipe - the child's stdout or stderr
fn read_lines<R: std::io::Read + Send + 'static>(pipe: Option<R>) -> mpsc::Receiver<String> {
    let (sender, receiver) = mpsc::channel();
    if let Some(pipe) = pipe {
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).lines() {
                let Ok(line) = line else { break };
                if sender.send(line).is_err() {
                    break;
                }
            }
        });
    }
    receiver
}

/// Turns an answer line into a process outcome. `exit_code` 2 is a block whose reason is the
/// line's `reason`, or stderr.
/// @param line - the answer line
/// @param stderr - what the process wrote to stderr meanwhile
fn answer_from_line(line: &str, stderr: String) -> RawOutcome {
    let parsed: Value = serde_json::from_str(line.trim()).unwrap_or(Value::Null);
    let code = parsed["exit_code"].as_i64().unwrap_or(0) as i32;
    if code == 2 && parsed.get("decision").is_none() {
        let reason = parsed["reason"].as_str().map(String::from).unwrap_or(stderr);
        return RawOutcome { exit_code: Some(2), stdout: String::new(), stderr: reason, failure: None };
    }
    RawOutcome { exit_code: Some(code), stdout: line.to_string(), stderr, failure: None }
}

/// The note added to an exit message when the process wrote to stderr.
/// @param stderr - what it wrote
fn stderr_note(stderr: &str) -> String {
    let line = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("");
    if line.is_empty() { String::new() } else { format!(": {line}") }
}
