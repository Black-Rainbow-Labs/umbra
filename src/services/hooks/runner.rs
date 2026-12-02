//! Starting one hook process and collecting its answer. A list in `run` is started directly, with
//! no shell, after its first item is found on PATH; on Windows a `.cmd` or `.bat` target goes
//! through `cmd /c` and a `.ps1` target through `pwsh -NoProfile -File`. A string in `run` runs
//! in the bash tool's shell with no profile and no rc file. Hooks always run on this machine.

use std::collections::BTreeMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use super::protocol::RawOutcome;
use crate::models::hook::HookRun;
use crate::utils::process::{kill_tree, own_process_group, spawn_byte_reader, wait_for_exit, Ending, ProcessJob};

/// The most bytes kept from a hook's stdout, and again from its stderr.
pub const HOOK_OUTPUT_LIMIT: usize = 1_000_000;

/// What every hook process of a session gets: the folder it runs in and its environment.
#[derive(Debug, Clone, Default)]
pub struct Launch {
    pub cwd: PathBuf,
    pub env: BTreeMap<String, String>,
    /// The bash tool's shell, for a hook given as a string.
    pub shell: Vec<String>,
}

/// A hook process that was started and has its stdin written.
pub struct Started {
    child: Child,
    job: Option<ProcessJob>,
    stdout: mpsc::Receiver<(Vec<u8>, bool)>,
    stderr: mpsc::Receiver<(Vec<u8>, bool)>,
    started: Instant,
}

/// Builds the command for a hook's `run`, without starting it.
/// @param run - the hook's `run` setting
/// @param launch - the folder, environment and shell
pub fn build_command(run: &HookRun, launch: &Launch) -> Result<Command, String> {
    let mut command = match run {
        HookRun::Args(args) => direct_command(args, &launch.cwd)?,
        HookRun::Shell(text) => shell_command(text, &launch.shell),
    };
    command.current_dir(&launch.cwd).envs(&launch.env).env_remove("BASH_ENV").env_remove("ENV");
    Ok(command)
}

/// The command for a list of arguments, started with no shell. `.cmd`, `.bat` and `.ps1` targets
/// on Windows get the program that runs them.
/// @param args - the program and its arguments
/// @param cwd - the folder a relative program path is read from
fn direct_command(args: &[String], cwd: &Path) -> Result<Command, String> {
    let program = resolve_program(&args[0], cwd).ok_or_else(|| format!("the command `{}` was not found on PATH", args[0]))?;
    let extension = program.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    let mut command = match extension.as_str() {
        "cmd" | "bat" if cfg!(windows) => {
            let mut c = Command::new("cmd");
            c.arg("/c").arg(&program);
            c
        }
        "ps1" => {
            let shell = resolve_program("pwsh", cwd).or_else(|| resolve_program("powershell", cwd)).ok_or("a .ps1 hook needs pwsh or powershell on PATH")?;
            let mut c = Command::new(shell);
            c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&program);
            c
        }
        _ => Command::new(&program),
    };
    command.args(&args[1..]);
    Ok(command)
}

/// The command for a hook given as one string: the bash tool's shell without a profile or rc
/// file, or `cmd /C` where there is no bash.
/// @param text - the command line
/// @param shell - the bash tool's shell and its flags
fn shell_command(text: &str, shell: &[String]) -> Command {
    let program = shell.first().cloned().unwrap_or_else(|| "bash".into());
    let stem = Path::new(&program).file_stem().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let mut command = Command::new(&program);
    if stem == "cmd" {
        command.args(["/C", text]);
    } else if stem == "bash" {
        command.args(["--noprofile", "--norc", "-c", text]);
    } else {
        command.args(["-c", text]);
    }
    command
}

/// Finds a program: a path with a folder in it is read from `cwd`; a bare name is searched on
/// PATH, with Windows' PATHEXT extensions and `.ps1`.
/// @param name - the program name or path
/// @param cwd - the folder a relative path is read from
pub fn resolve_program(name: &str, cwd: &Path) -> Option<PathBuf> {
    let with_extensions = |base: PathBuf| -> Option<PathBuf> {
        if base.is_file() && (base.extension().is_some() || !cfg!(windows)) {
            return Some(base);
        }
        windows_extensions().iter().map(|ext| PathBuf::from(format!("{}{ext}", base.display()))).find(|p| p.is_file())
    };
    if name.contains('/') || name.contains('\\') {
        let path = Path::new(name);
        return with_extensions(if path.is_absolute() { path.to_path_buf() } else { cwd.join(path) });
    }
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths).find_map(|dir| with_extensions(dir.join(name)))
}

/// The extensions tried after a bare name on Windows, from PATHEXT, and `.ps1`. None elsewhere.
fn windows_extensions() -> Vec<String> {
    if !cfg!(windows) {
        return Vec::new();
    }
    let pathext = std::env::var("PATHEXT").unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into());
    let mut list: Vec<String> = pathext.split(';').filter(|e| !e.is_empty()).map(|e| e.to_lowercase()).collect();
    list.push(".ps1".into());
    list
}

/// True for the Microsoft Store's `python` and `python3` stubs, which open the Store instead of
/// running anything.
/// @param program - the resolved program
pub fn is_store_python_stub(program: &Path) -> bool {
    let text = program.to_string_lossy().to_lowercase();
    text.contains("\\windowsapps\\") && program.file_stem().and_then(|s| s.to_str()).is_some_and(|s| s.to_lowercase().starts_with("python"))
}

/// Starts a hook and writes its input to stdin on a thread of its own, so a hook that does not
/// read stdin cannot block Umbra.
/// @param command - the built command
/// @param input - the JSON line the hook reads
pub fn start(mut command: Command, input: String) -> Result<Started, String> {
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    own_process_group(&mut command);
    let mut child = command.spawn().map_err(|e| format!("could not start: {e}"))?;
    let job = ProcessJob::track(&child);
    if let Some(mut stdin) = child.stdin.take() {
        std::thread::spawn(move || {
            let _ = stdin.write_all(input.as_bytes());
        });
    }
    let stdout = spawn_byte_reader(child.stdout.take(), HOOK_OUTPUT_LIMIT);
    let stderr = spawn_byte_reader(child.stderr.take(), HOOK_OUTPUT_LIMIT);
    Ok(Started { child, job, stdout, stderr, started: Instant::now() })
}

/// Waits for a started hook, at most `timeout` from when it started, and returns what it
/// produced. A hook past its timeout or stopped by Ctrl+C is killed with everything it started.
/// @param started - the started hook
/// @param timeout - how long it may take
pub fn finish(mut started: Started, timeout: Duration) -> (RawOutcome, Vec<String>) {
    let left = timeout.saturating_sub(started.started.elapsed());
    let ending = wait_for_exit(&mut started.child, left.max(Duration::from_millis(1)));
    if !matches!(ending, Ending::Exited(_)) {
        if let Some(job) = &started.job {
            job.kill();
        }
        kill_tree(&mut started.child);
    }
    let grace = Duration::from_secs(2);
    let (stdout, out_cut) = started.stdout.recv_timeout(grace).unwrap_or_default();
    let (stderr, err_cut) = started.stderr.recv_timeout(grace).unwrap_or_default();
    let mut warnings = Vec::new();
    let stdout = decode(&stdout, "stdout", out_cut, &mut warnings);
    let stderr = decode(&stderr, "stderr", err_cut, &mut warnings);
    let failure = match ending {
        Ending::Exited(_) => None,
        Ending::TimedOut => Some(format!("did not finish within {} seconds and was stopped", timeout.as_secs())),
        Ending::Interrupted(_) => Some("was stopped by Ctrl+C".to_string()),
    };
    let exit_code = match ending {
        Ending::Exited(code) => code,
        _ => None,
    };
    (RawOutcome { exit_code, stdout, stderr, failure }, warnings)
}

/// Decodes a hook's output as UTF-8, with a warning when it is not valid UTF-8 or was cut.
/// @param bytes - the output
/// @param which - `stdout` or `stderr`, for the warning
/// @param cut - true when output past the limit was left out
/// @param warnings - where warnings go
fn decode(bytes: &[u8], which: &str, cut: bool, warnings: &mut Vec<String>) -> String {
    if cut {
        warnings.push(format!("{which} was longer than {HOOK_OUTPUT_LIMIT} bytes; the rest was left out"));
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_string(),
        Err(_) => {
            warnings.push(format!("{which} is not valid UTF-8; the bytes that are not were replaced"));
            String::from_utf8_lossy(bytes).into_owned()
        }
    }
}

/// Starts a hook in the background: it gets its input and is not waited for, and a thread stops
/// it at its timeout. Its output has no effect.
/// @param command - the built command
/// @param input - the JSON line the hook reads
/// @param timeout - how long it may run
pub fn start_background(command: Command, input: String, timeout: Duration) -> Result<(), String> {
    let started = start(command, input)?;
    std::thread::spawn(move || {
        let _ = finish(started, timeout);
    });
    Ok(())
}
