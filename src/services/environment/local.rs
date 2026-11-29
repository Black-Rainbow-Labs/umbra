//! Runs each command in a fresh shell on this machine, the way mini-swe-agent's
//! LocalEnvironment does. Nothing carries over between commands: `cd` and `export` are lost.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use wait_timeout::ChildExt;

use super::Environment;
use crate::services::change_summary_service::{added_test_names, changes_since, drop_named_appends, new_text_runs, take_snapshot, Snapshot};
use crate::models::action::Observation;
use crate::utils::output_text::decode_output;
use crate::models::config::EnvironmentConfig;
use crate::utils::interrupt;
use crate::utils::process::{own_process_group, ProcessJob};

/// A shell on the host.
pub struct LocalEnvironment {
    config: EnvironmentConfig,
    cwd: PathBuf,
    shell: Vec<String>,
    /// With `persistent_shell`: the file each command saves its working directory and exported
    /// variables to, and the next command reads them from (task-2617, E10).
    state_file: Option<PathBuf>,
    /// With `change_summary`: the working directory as the last command left it (E35).
    changes: ChangeState,
}

/// Where the change summary is in a session.
enum ChangeState {
    /// Not taken yet: the first command takes it.
    NotTaken,
    /// The working directory after the last command.
    Taken(Snapshot),
    /// The setting is off, or the working directory has too many files.
    Off,
}

impl LocalEnvironment {
    /// Builds the environment and picks the shell.
    /// @param config - the environment settings
    /// @param default_cwd - the folder used when the config gives none
    pub fn new(config: EnvironmentConfig, default_cwd: &Path) -> Self {
        let cwd = if config.cwd.is_empty() { default_cwd.to_path_buf() } else { PathBuf::from(&config.cwd) };
        let shell = if config.shell.is_empty() { find_default_shell() } else { config.shell.clone() };
        let state_file = (config.persistent_shell && is_posix_shell(&shell)).then(new_state_file);
        let changes = if config.change_summary { ChangeState::NotTaken } else { ChangeState::Off };
        LocalEnvironment { config, cwd, shell, state_file, changes }
    }

    /// Runs the first shell entry as a program with the given arguments, with the timeout and
    /// output capture of `execute`. The Docker environment uses this to run `docker exec`.
    /// @param args - the program's arguments
    /// @param label - the command text, for the timeout message
    pub fn execute_args(&self, args: &[String], label: &str) -> Observation {
        self.execute_args_for(args, label, self.config.timeout)
    }

    /// Runs the shell with the given arguments and a timeout in seconds.
    /// @param args - the program's arguments
    /// @param label - the command text, for the timeout message
    /// @param seconds - how long the command may run
    fn execute_args_for(&self, args: &[String], label: &str, seconds: u64) -> Observation {
        let mut process = Command::new(&self.shell[0]);
        process.args(args).current_dir(&self.cwd).envs(&self.config.env).envs(crate::services::control_service::env_vars()).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        own_process_group(&mut process);
        match process.spawn() {
            Ok(child) => wait_for_output(child, Duration::from_secs(seconds.max(1)), label, self.config.max_timeout.max(self.config.timeout), self.config.output_code_page),
            Err(e) => Observation::failed("", format!("An error occurred while executing the command: could not start {}: {e}", self.shell[0])),
        }
    }
}

impl LocalEnvironment {
    /// Takes the working directory's snapshot before the first command when the change summary
    /// is on. A directory with too many files turns it off for the session.
    fn snapshot_before(&mut self) {
        if matches!(self.changes, ChangeState::NotTaken) {
            self.changes = take_snapshot(&self.cwd).map_or(ChangeState::Off, ChangeState::Taken);
        }
    }

    /// Compares the working directory with the snapshot, keeps the new snapshot, and returns the
    /// entries for the files the command changed, with the new non ASCII runs on their added lines
    /// when `unseen_text_check` is on (E38). With `change_summary_skip_appends`, the entry of a
    /// file the command only appended to with `>>` is left out (E44).
    /// The test names defined on added lines of the changed code files come back as well (E57).
    /// @param command - the command text the model sent
    fn changes_after(&mut self, command: &str) -> (Vec<String>, Vec<(usize, String)>, Vec<String>) {
        let ChangeState::Taken(old) = &self.changes else { return (Vec::new(), Vec::new(), Vec::new()) };
        match changes_since(&self.cwd, old) {
            Some((new, entries)) => {
                let names = added_test_names(old, &new, &entries);
                let runs = if self.config.unseen_text_check { new_text_runs(old, &new, &entries) } else { Vec::new() };
                let (entries, runs) = if self.config.change_summary_skip_appends { drop_named_appends(old, &new, entries, runs, command) } else { (entries, runs) };
                self.changes = ChangeState::Taken(new);
                (entries, runs, names)
            }
            None => {
                self.changes = ChangeState::Off;
                (Vec::new(), Vec::new(), Vec::new())
            }
        }
    }
}

impl Environment for LocalEnvironment {
    /// Runs one command with stdout and stderr merged, killing it after the timeout.
    /// @param command - the shell command text
    fn execute(&mut self, command: &str) -> Observation {
        self.execute_timed(command, None)
    }

    /// Runs one command with the timeout the model asked for, no more than `max_timeout`, or
    /// the configured timeout when it asked for none.
    /// @param command - the shell command text
    /// @param timeout - seconds the model asked for, or None
    fn execute_timed(&mut self, command: &str, timeout: Option<u64>) -> Observation {
        let mut args: Vec<String> = self.shell[1..].to_vec();
        let command_text = match &self.state_file {
            Some(state) => with_saved_state(command, state),
            None => command.to_string(),
        };
        let text = wrap_command(&self.shell, &command_text);
        let script = if self.config.command_file && is_posix_shell(&self.shell) { write_command_file(&text) } else { None };
        match &script {
            Some(path) => args = script_args(&self.shell, path),
            None => args.push(text),
        }
        let seconds = timeout.map_or(self.config.timeout, |asked| asked.clamp(1, self.config.max_timeout.max(self.config.timeout)));
        self.snapshot_before();
        let mut observation = self.execute_args_for(&args, command, seconds);
        if let Some(path) = script {
            let _ = std::fs::remove_file(path);
        }
        (observation.changed, observation.new_text, observation.added_test_names) = self.changes_after(command);
        observation
    }

    /// Values the prompt templates can use: the platform, the working folder, the timeout, and the
    /// path of the running Umbra binary, which the agent can run to change Umbra itself.
    fn template_vars(&self) -> Value {
        let umbra_bin = std::env::current_exe().map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
        json!({ "cwd": self.cwd.to_string_lossy(), "timeout": self.config.timeout, "shell": self.shell.join(" "), "environment_kind": "local", "umbra_bin": umbra_bin, "persistent_shell": self.state_file.is_some(), "output_limit": self.config.output_limit_chars.unwrap_or(10_000) })
    }

    /// Removes the shell state file.
    fn close(&mut self) {
        if let Some(state) = self.state_file.take() {
            let _ = std::fs::remove_file(state);
        }
    }

    /// The settings recorded in the trajectory.
    fn describe(&self) -> Value {
        json!({ "environment": self.config, "environment_type": "umbra.local", "shell": self.shell })
    }

    /// The working directory the last command ended in, read from the shell state file.
    fn shell_dir(&self) -> Option<String> {
        let text = std::fs::read_to_string(self.state_file.as_ref()?).ok()?;
        text.lines().rev().find_map(|line| line.strip_prefix("cd ")).map(unquote_shell_word)
    }

    /// Rewrites the shell state file so the next command starts in `dir`.
    /// @param dir - the directory
    fn set_shell_dir(&mut self, dir: &str) {
        let Some(state) = &self.state_file else { return };
        let Ok(text) = std::fs::read_to_string(state) else { return };
        let quoted = format!("cd '{}'", dir.replace('\'', "'\\''"));
        let kept: Vec<String> = text.lines().filter(|line| !line.starts_with("cd ")).map(String::from).chain(std::iter::once(quoted)).collect();
        let _ = std::fs::write(state, kept.join("\n") + "\n");
    }

    /// Commands run on this machine.
    fn is_local(&self) -> bool {
        true
    }
}

/// Reads back a word bash's `printf %q` wrote: backslash escapes and `$'...'` quoting.
/// @param word - the quoted word
fn unquote_shell_word(word: &str) -> String {
    let inner = word.strip_prefix("$'").and_then(|w| w.strip_suffix('\'')).or_else(|| word.strip_prefix('\'').and_then(|w| w.strip_suffix('\''))).unwrap_or(word);
    let mut out = String::new();
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if let Some(next) = chars.next() {
                out.push(next);
            }
        } else {
            out.push(ch);
        }
    }
    out
}

/// Returns true for bash and the shells like it, which `exec 2>&1` and the state file work in.
/// @param shell - the shell program and flags
fn is_posix_shell(shell: &[String]) -> bool {
    let program = Path::new(&shell[0]).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    ["bash", "sh", "zsh", "dash"].contains(&program.as_str())
}

/// A new, unused path for a session's shell state file in the system temp folder.
fn new_state_file() -> PathBuf {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    std::env::temp_dir().join(format!("umbra-shell-{}-{nanos}.sh", std::process::id()))
}

/// Writes a command's text to a new script file in the system temp folder, as UTF-8 with the
/// text's own line ends, and returns its path, or None when the file cannot be written. Git bash on
/// Windows cuts a `-c` argument at about 8,170 characters and turns two backslashes in a row into
/// one, so with `command_file` the shell reads the command from this file instead (E53).
/// @param text - the full command text the shell runs
fn write_command_file(text: &str) -> Option<PathBuf> {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let path = std::env::temp_dir().join(format!("umbra-command-{}-{nanos}.sh", std::process::id()));
    std::fs::write(&path, text.as_bytes()).ok().map(|_| path)
}

/// The shell's arguments for running a script file: its flags without the `-c` that would take
/// the command text (`-lc` keeps `-l`), then the file's path with forward slashes.
/// @param shell - the shell program and flags
/// @param script - the script file
fn script_args(shell: &[String], script: &Path) -> Vec<String> {
    let mut args: Vec<String> = Vec::new();
    for flag in &shell[1..] {
        if flag == "-c" {
            continue;
        }
        match flag.strip_suffix('c') {
            Some(rest) if flag.starts_with('-') && !flag.starts_with("--") && rest.len() > 1 => args.push(rest.to_string()),
            _ => args.push(flag.clone()),
        }
    }
    args.push(script.to_string_lossy().replace('\\', "/"));
    args
}

/// Wraps a command so it starts in the working directory and with the exported variables the
/// previous command ended with, and saves its own for the next one. The command's exit code is
/// kept. A command that calls `exit` itself saves nothing, so the next one starts as this one did.
/// @param command - the command text
/// @param state - the state file
fn with_saved_state(command: &str, state: &Path) -> String {
    let path = state.to_string_lossy().replace('\\', "/").replace('\'', "'\\''");
    format!("[ -f '{path}' ] && . '{path}' 2>/dev/null\n{command}\n__umbra_rc=$?\n{{ export -p; printf 'cd %q\\n' \"$PWD\"; }} > '{path}' 2>/dev/null\nexit $__umbra_rc")
}

/// Makes the shell send stderr to stdout so the output keeps its original order. Only shells
/// that understand `exec 2>&1` get it; anything else has its stderr appended after stdout.
/// @param shell - the shell program and flags
/// @param command - the command text
fn wrap_command(shell: &[String], command: &str) -> String {
    let program = Path::new(&shell[0]).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    if ["bash", "sh", "zsh", "dash"].contains(&program.as_str()) { format!("exec 2>&1\n{command}") } else { command.to_string() }
}

/// Picks bash. On Windows that is Git for Windows' bash, never `System32\bash.exe`, which runs
/// commands inside WSL instead of on Windows. Falls back to `cmd /C` when no bash exists.
pub fn find_default_shell() -> Vec<String> {
    if !cfg!(windows) {
        return vec!["bash".into(), "-c".into()];
    }
    let candidates = [r"C:\Program Files\Git\bin\bash.exe", r"C:\Program Files (x86)\Git\bin\bash.exe"];
    if let Some(found) = candidates.iter().find(|p| Path::new(p).exists()) {
        return vec![found.to_string(), "-c".into()];
    }
    if let Some(found) = bash_on_path() {
        return vec![found.to_string_lossy().into_owned(), "-c".into()];
    }
    vec!["cmd".into(), "/C".into()]
}

/// Searches PATH for bash.exe, skipping the WSL launcher in the Windows folder.
fn bash_on_path() -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|dir| dir.join("bash.exe")).find(|p| p.exists() && !p.to_string_lossy().to_lowercase().contains(r"\windows\"))
}

/// How a command's wait ended.
enum Ending {
    Exited(Option<i32>),
    TimedOut,
    /// Ctrl+C was pressed, after this many seconds.
    Interrupted(f64),
}

/// Waits for the command, collecting both pipes. It is killed when the timeout passes or when
/// the person presses Ctrl+C, and the output so far is kept either way.
/// @param child - the running shell
/// @param timeout - how long to wait
/// @param command - the command text, for the timeout message
/// @param max_timeout - the most seconds a command may ask for, named in the timeout message
/// @param code_page - the `environment.output_code_page` setting, for decoding the output
fn wait_for_output(mut child: Child, timeout: Duration, command: &str, max_timeout: u64, code_page: bool) -> Observation {
    let job = ProcessJob::track(&child);
    let stdout = spawn_reader(child.stdout.take(), code_page);
    let stderr = spawn_reader(child.stderr.take(), code_page);
    let ending = wait_for_exit(&mut child, timeout);
    if !matches!(ending, Ending::Exited(_)) {
        if let Some(job) = &job {
            job.kill();
        }
        kill_tree(&mut child);
    }
    let grace = Duration::from_secs(2);
    let mut output = stdout.recv_timeout(grace).unwrap_or_default();
    output.push_str(&stderr.recv_timeout(grace).unwrap_or_default());
    match ending {
        Ending::Exited(code) => Observation { output, returncode: code.unwrap_or(-1), exception_info: String::new(), images: Vec::new(), ..Default::default() },
        Ending::TimedOut => Observation::failed(output, timeout_message(command, timeout.as_secs(), max_timeout)),
        Ending::Interrupted(seconds) => Observation::failed(output, format!("{INTERRUPTED_COMMAND} after {seconds:.1} seconds")),
    }
}

/// The error a command gets when it runs past its timeout: what happened, and the two ways to
/// run something long.
/// @param command - the command text
/// @param seconds - the timeout it had
/// @param max_timeout - the most seconds a command may ask for
fn timeout_message(command: &str, seconds: u64, max_timeout: u64) -> String {
    format!("Command '{command}' timed out after {seconds} seconds and was stopped; any output it printed is above. If it needs longer, run it again with a larger timeout argument (up to {max_timeout} seconds). For something longer than that, start it in the background with its output in a file, for example `nohup <command> > run.log 2>&1 &`, and check the file. If it was waiting for input, pass the flag that makes it run without asking.")
}

/// The start of the error a command gets when Ctrl+C stops it.
pub const INTERRUPTED_COMMAND: &str = "The user interrupted this command (Ctrl+C)";

/// Waits for the shell to exit, checking for Ctrl+C every 100 ms.
/// @param child - the running shell
/// @param timeout - how long to wait
fn wait_for_exit(child: &mut Child, timeout: Duration) -> Ending {
    let started = Instant::now();
    loop {
        match child.wait_timeout(interrupt::POLL) {
            Ok(Some(status)) => return Ending::Exited(status.code()),
            Ok(None) => {}
            Err(_) => return Ending::Exited(None),
        }
        if interrupt::is_pending() {
            return Ending::Interrupted(started.elapsed().as_secs_f64());
        }
        if started.elapsed() >= timeout {
            return Ending::TimedOut;
        }
    }
}

/// Reads a pipe to the end on its own thread and sends the text back. Reading on a thread means
/// a full pipe can never block the command, and a pipe held open by a leftover grandchild
/// cannot block Umbra.
/// @param pipe - the child's stdout or stderr
/// @param code_page - decode lines that are not UTF-8 with the Windows ANSI code page (E56)
fn spawn_reader<R: Read + Send + 'static>(pipe: Option<R>, code_page: bool) -> mpsc::Receiver<String> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let text = pipe.map(|pipe| read_bounded(pipe, KEPT_OUTPUT_BYTES, code_page)).unwrap_or_default();
        let _ = sender.send(text);
    });
    receiver
}

/// The most bytes kept from the start of a pipe, and again from its end.
const KEPT_OUTPUT_BYTES: usize = 1_000_000;

/// Reads a pipe to the end, keeping the first and the last `keep` bytes. Bytes in between are
/// counted and named in one line where they were left out (task-2643, E23): a command that
/// printed without end kept all 420 MB it printed in memory, in the session journal and in the
/// trajectory, while the model is shown 5,000 characters from each end.
/// @param pipe - the pipe
/// @param keep - how many bytes to keep at each end
/// @param code_page - decode lines that are not UTF-8 with the Windows ANSI code page (E56)
fn read_bounded<R: Read>(mut pipe: R, keep: usize, code_page: bool) -> String {
    let mut head: Vec<u8> = Vec::new();
    let mut tail: std::collections::VecDeque<u8> = std::collections::VecDeque::new();
    let mut dropped: u64 = 0;
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        let read = match pipe.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        let mut bytes = &chunk[..read];
        let room = keep.saturating_sub(head.len()).min(bytes.len());
        head.extend_from_slice(&bytes[..room]);
        bytes = &bytes[room..];
        tail.extend(bytes);
        if tail.len() > keep {
            let over = tail.len() - keep;
            tail.drain(..over);
            dropped += over as u64;
        }
    }
    let mut text = decode_output(&head, code_page);
    if dropped > 0 {
        text.push_str(&format!("
[umbra: {dropped} bytes of output were not kept here]
"));
    }
    text.push_str(&decode_output(tail.make_contiguous(), code_page));
    text
}

/// Kills the shell and everything it started.
/// @param child - the shell process Umbra started
fn kill_tree(child: &mut Child) {
    let pid = child.id().to_string();
    if cfg!(windows) {
        let _ = Command::new("taskkill").args(["/F", "/T", "/PID", &pid]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    } else {
        let _ = Command::new("kill").args(["-9", &format!("-{pid}")]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_under_the_limit_is_kept_whole() {
        let text = "line one\nline two\n".repeat(100);
        assert_eq!(read_bounded(text.as_bytes(), 10_000, false), text);
    }

    #[test]
    fn output_over_the_limit_keeps_both_ends_and_says_how_much_was_left_out() {
        let text: String = (0..30_000).map(|i| format!("{i:05}\n")).collect();
        let kept = read_bounded(text.as_bytes(), 1_000, false);
        assert!(kept.starts_with(&text[..1_000]), "the start is kept");
        assert!(kept.ends_with(&text[text.len() - 1_000..]), "the end is kept");
        let left_out = text.len() - 2_000;
        assert!(kept.contains(&format!("[umbra: {left_out} bytes of output were not kept here]")), "{}", &kept[990..1_070]);
        assert!(kept.len() < 2_100);
    }
}
