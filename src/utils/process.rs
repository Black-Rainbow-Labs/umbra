//! Starting child processes so Ctrl+C reaches Umbra and not them.

use std::io::Read;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use wait_timeout::ChildExt;

use crate::utils::interrupt;
use crate::utils::output_text::decode_output;

/// Windows' `CREATE_NEW_PROCESS_GROUP`. A process in its own group has Ctrl+C turned off.
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

/// Puts a child in its own process group, so a Ctrl+C typed in Umbra's terminal is not sent to
/// it. Umbra stops the child itself when it needs to. On Unix this also lets a kill reach
/// everything the child started.
/// @param process - the command being built
#[cfg(unix)]
pub fn own_process_group(process: &mut Command) {
    use std::os::unix::process::CommandExt;
    process.process_group(0);
}

/// Puts a child in its own process group, so a Ctrl+C typed in Umbra's console is not sent to
/// it. Umbra stops the child itself when it needs to, with `taskkill /T`.
/// @param process - the command being built
#[cfg(windows)]
pub fn own_process_group(process: &mut Command) {
    use std::os::windows::process::CommandExt;
    process.creation_flags(CREATE_NEW_PROCESS_GROUP);
}

/// Other platforms have no process groups to set.
/// @param _process - the command being built
#[cfg(not(any(unix, windows)))]
pub fn own_process_group(_process: &mut Command) {}

/// Everything a command started, so all of it can be stopped. On Windows that is a job object:
/// Git Bash starts a program such as `sleep.exe` from a process outside bash's own process tree,
/// so `taskkill /T` on bash misses it, while a job holds every process started inside it.
pub struct ProcessJob {
    #[cfg(windows)]
    handle: windows_sys::Win32::Foundation::HANDLE,
}

// SAFETY: a job handle can be used and closed from any thread.
#[cfg(windows)]
unsafe impl Send for ProcessJob {}

#[cfg(windows)]
impl ProcessJob {
    /// Puts a just started child in a new job. Returns None when Windows refuses, for example
    /// when Umbra itself runs in a job that does not allow nested jobs.
    /// @param child - the child process
    pub fn track(child: &std::process::Child) -> Option<Self> {
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::JobObjects::{AssignProcessToJobObject, CreateJobObjectW};
        // SAFETY: plain Win32 calls; the job handle is closed on failure and on drop.
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return None;
            }
            if AssignProcessToJobObject(handle, child.as_raw_handle() as _) == 0 {
                CloseHandle(handle);
                return None;
            }
            Some(ProcessJob { handle })
        }
    }

    /// Stops every process in the job.
    pub fn kill(&self) {
        // SAFETY: the handle is a live job handle owned by this value.
        unsafe {
            windows_sys::Win32::System::JobObjects::TerminateJobObject(self.handle, 1);
        }
    }
}

#[cfg(windows)]
impl Drop for ProcessJob {
    /// Closes the job handle. Processes still in the job keep running, so a command that starts
    /// a server in the background is not stopped when it returns.
    fn drop(&mut self) {
        // SAFETY: the handle is a live job handle owned by this value.
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.handle);
        }
    }
}

#[cfg(not(windows))]
impl ProcessJob {
    /// Unix uses the process group instead, so there is nothing to track.
    /// @param _child - the child process
    pub fn track(_child: &std::process::Child) -> Option<Self> {
        None
    }

    /// Nothing to stop; the process group kill covers it.
    pub fn kill(&self) {}
}

/// How a command's wait ended.
pub enum Ending {
    Exited(Option<i32>),
    TimedOut,
    /// Ctrl+C was pressed, after this many seconds.
    Interrupted(f64),
}

/// Waits for a child to exit, checking for Ctrl+C every 100 ms.
/// @param child - the running process
/// @param timeout - how long to wait
pub fn wait_for_exit(child: &mut Child, timeout: Duration) -> Ending {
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
pub fn spawn_reader<R: Read + Send + 'static>(pipe: Option<R>, code_page: bool) -> mpsc::Receiver<String> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let text = pipe.map(|pipe| read_bounded(pipe, KEPT_OUTPUT_BYTES, code_page)).unwrap_or_default();
        let _ = sender.send(text);
    });
    receiver
}

/// Reads a pipe to the end on its own thread and sends back its bytes, keeping at most `limit`
/// of them and saying whether more were left out.
/// @param pipe - the child's stdout or stderr
/// @param limit - the most bytes kept
pub fn spawn_byte_reader<R: Read + Send + 'static>(pipe: Option<R>, limit: usize) -> mpsc::Receiver<(Vec<u8>, bool)> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        let mut kept = Vec::new();
        let mut cut = false;
        if let Some(mut pipe) = pipe {
            let mut chunk = vec![0u8; 64 * 1024];
            while let Ok(read) = pipe.read(&mut chunk) {
                if read == 0 {
                    break;
                }
                let room = limit.saturating_sub(kept.len()).min(read);
                kept.extend_from_slice(&chunk[..room]);
                cut |= room < read;
            }
        }
        let _ = sender.send((kept, cut));
    });
    receiver
}

/// The most bytes kept from the start of a pipe, and again from its end.
pub const KEPT_OUTPUT_BYTES: usize = 1_000_000;

/// Reads a pipe to the end, keeping the first and the last `keep` bytes. Bytes in between are
/// counted and named in one line where they were left out (task-2643, E23): a command that
/// printed without end kept all 420 MB it printed in memory, in the session journal and in the
/// trajectory, while the model is shown 5,000 characters from each end.
/// @param pipe - the pipe
/// @param keep - how many bytes to keep at each end
/// @param code_page - decode lines that are not UTF-8 with the Windows ANSI code page (E56)
pub fn read_bounded<R: Read>(mut pipe: R, keep: usize, code_page: bool) -> String {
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

/// Kills a child and everything it started.
/// @param child - the process Umbra started
pub fn kill_tree(child: &mut Child) {
    let pid = child.id().to_string();
    if cfg!(windows) {
        let _ = Command::new("taskkill").args(["/F", "/T", "/PID", &pid]).stdout(Stdio::null()).stderr(Stdio::null()).status();
    } else {
        kill_group(child.id());
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Stops a child and everything it started. On Windows a job, when there is one, stops the whole
/// tree at once; `taskkill /T` is used only without a job, because it takes about a second.
/// @param child - the process Umbra started
/// @param job - the job that holds it, if Windows allowed one
pub fn stop_tree(child: &mut Child, job: Option<&ProcessJob>) {
    match job {
        Some(job) if cfg!(windows) => {
            job.kill();
            let _ = child.kill();
            let _ = child.wait();
        }
        _ => kill_tree(child),
    }
}

/// Sends SIGKILL to the process group the child leads. The child was started with
/// `own_process_group`, so its group id is its process id. The `kill` program is not used:
/// procps-ng 4.0.4 reads `kill -9 -<pid>` so that it signals every process of the user.
/// @param pid - the child's process id, which is also its group id
#[cfg(unix)]
fn kill_group(pid: u32) {
    let Ok(group) = libc::pid_t::try_from(pid) else { return };
    if group > 1 {
        unsafe {
            libc::killpg(group, libc::SIGKILL);
        }
    }
}

/// Nothing to do on Windows, where `taskkill /T` stops the tree.
/// @param _pid - unused
#[cfg(not(unix))]
fn kill_group(_pid: u32) {}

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
