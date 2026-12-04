//! The scratch folder of a session: a folder beside the session file for helper scripts, backups
//! and other files the model makes while it works, kept out of the project and out of `/tmp`.

use std::path::{Path, PathBuf};

/// The scratch folder of a session: the session file's name with `.scratch` in place of its
/// extension.
/// @param trajectory - the session file
pub fn scratch_path(trajectory: &Path) -> PathBuf {
    trajectory.with_extension("scratch")
}

/// Creates the scratch folder of a session and returns it with forward slashes, a form both Git
/// Bash and Windows programs read. None when the folder cannot be created.
/// @param trajectory - the session file
pub fn ensure_scratch(trajectory: &Path) -> Option<String> {
    let path = scratch_path(trajectory);
    let path = if path.is_absolute() { path } else { std::env::current_dir().ok()?.join(path) };
    std::fs::create_dir_all(&path).ok()?;
    Some(path.to_string_lossy().replace('\\', "/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_scratch_folder_sits_beside_the_session_file() {
        assert_eq!(scratch_path(Path::new("/s/abc.traj.json")), PathBuf::from("/s/abc.traj.scratch"));
    }
}
