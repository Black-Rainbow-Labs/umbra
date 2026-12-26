//! The memory store's encryption key. The key arrives in one environment variable, which is read
//! once when Umbra starts and removed from Umbra's own environment, so no command, hook or MCP
//! server Umbra starts can read it. The key's text is never printed, logged or written to a file.

use std::path::PathBuf;
use std::sync::OnceLock;

use anyhow::{Result, anyhow, bail};

use crate::models::memory::{DEFAULT_KEY_ENV, MemoryConfig};
use crate::repositories::config_repository::load_user_config;
use crate::repositories::memory_repository::{EncryptionKey, parse_key};

/// Inillucent's variable for the folder `inillucent setup-embeddings` installs into.
const INILLUCENT_HOME: &str = "INILLUCENT_HOME";

/// What the key variable held when Umbra started.
struct StartKey {
    /// The variable's name.
    variable: String,
    /// The key's text, None when the variable was not set, or why the value cannot be used.
    text: std::result::Result<Option<String>, String>,
}

/// The key read at the start of the process.
static START_KEY: OnceLock<StartKey> = OnceLock::new();

/// Reads the key variable, removes it from this process's environment, and points Inillucent at
/// the configured embedding folder. Must run before Umbra starts a thread or a child process. The
/// variable's name comes from `~/.umbra/config.toml` and the `--config` files, never from a
/// project's config. The default name is removed too when the config names another one.
/// @param config_files - the files given with `--config`
pub fn prepare_process(config_files: &[PathBuf]) {
    let config = load_user_config(config_files).map(|c| c.memory).unwrap_or_default();
    let text = if config.key_env.is_empty() { Ok(None) } else { read_variable(&config.key_env) };
    for name in [config.key_env.as_str(), DEFAULT_KEY_ENV] {
        if usable_name(name) {
            // SAFETY: Umbra has started no thread yet, so nothing reads the environment now.
            unsafe { std::env::remove_var(name) };
        }
    }
    if !config.embedding_dir.trim().is_empty() {
        // SAFETY: as above.
        unsafe { std::env::set_var(INILLUCENT_HOME, crate::utils::paths::expand_tilde(config.embedding_dir.trim())) };
    }
    let _ = START_KEY.set(StartKey { variable: config.key_env, text });
}

/// True for a name an environment variable can have. The standard library panics on others.
/// @param name - the variable's name
fn usable_name(name: &str) -> bool {
    !name.is_empty() && !name.contains(['=', '\0'])
}

/// Reads the key's text and checks that it is a key that can open a store again. An empty value is
/// an error, because a caller that failed to make a key must not get an unencrypted store.
/// @param name - the variable
fn read_variable(name: &str) -> std::result::Result<Option<String>, String> {
    if !usable_name(name) {
        return Err("memory.key_env is not a name an environment variable can have".into());
    }
    let Some(value) = std::env::var_os(name) else { return Ok(None) };
    let text = value.into_string().map_err(|_| format!("the memory key in {name} is not text"))?;
    if text.trim().is_empty() {
        return Err(format!("the environment variable {name} is set and empty, so there is no memory key"));
    }
    parse_key(&text).map_err(|why| format!("the memory key in {name} cannot be used: {why}"))?;
    Ok(Some(text))
}

/// The key the store is opened with, or None for an unencrypted store. An error means the store
/// must not be opened or created: the key is unusable, or `memory.require_key` is on and there is
/// none.
/// @param config - the memory settings
pub fn store_key(config: &MemoryConfig) -> Result<Option<EncryptionKey>> {
    match START_KEY.get().map(|k| &k.text) {
        Some(Err(why)) => bail!("{why}"),
        Some(Ok(Some(text))) => parse_key(text).map(Some).map_err(|why| anyhow!("{why}")),
        _ if config.require_key => bail!("memory.require_key is on and the environment variable {} held no key when Umbra started, so the memory store was not opened or created", variable_name(config)),
        _ => Ok(None),
    }
}

/// The name of the variable the key was read from.
/// @param config - the memory settings, for a process that read none
fn variable_name(config: &MemoryConfig) -> String {
    START_KEY.get().map(|k| k.variable.clone()).filter(|v| !v.is_empty()).unwrap_or_else(|| if config.key_env.is_empty() { DEFAULT_KEY_ENV.into() } else { config.key_env.clone() })
}

/// Gives the key to a new Umbra that replaces this one after an update. No other child gets it.
/// @param command - the command that starts the new Umbra
pub fn hand_over(command: &mut std::process::Command) {
    if let Some(StartKey { variable, text: Ok(Some(text)) }) = START_KEY.get() {
        command.env(variable, text);
    }
}

/// Explains a refused open in Umbra's own words when the store is encrypted and Umbra has no key.
/// @param config - the memory settings
pub fn missing_key_hint(config: &MemoryConfig) -> String {
    format!("the memory store is encrypted and Umbra has no key for it. Set the environment variable {} to its key", variable_name(config))
}
