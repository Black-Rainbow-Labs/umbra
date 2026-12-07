//! Reads the hooks from the config files, keeps the record of approved project hooks, and appends
//! hook run records to a session's `hooks.jsonl`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::models::hook::{HookEvent, HookRun, HookRunRecord, HookSpec, OnError, DEFAULT_HOOK_TIMEOUT};
use crate::utils::paths::umbra_home;

/// The hooks of every config file, and the problems found while reading them.
#[derive(Debug, Clone, Default)]
pub struct LoadedHooks {
    pub hooks: Vec<HookSpec>,
    /// One line per hook that could not be read, naming the file and the hook.
    pub problems: Vec<String>,
}

/// Reads the `hooks` table of each config file in the order user file, project file, each `-c`
/// file, and joins their lists. Config merging replaces arrays, so the lists are read here instead.
/// @param project_root - the project the run is in
/// @param extra_files - files given with `--config`
pub fn load_hooks(project_root: &Path, extra_files: &[PathBuf]) -> LoadedHooks {
    let project_file = project_root.join(".umbra").join("config.toml");
    let mut loaded = LoadedHooks::default();
    for path in crate::repositories::config_repository::config_file_order(project_root, extra_files) {
        let is_toml = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("toml"));
        if !path.exists() || !is_toml {
            continue;
        }
        read_file_hooks(&path, path == project_file, &mut loaded);
    }
    loaded
}

/// Reads the hooks of one config file into `loaded`.
/// @param path - the config file
/// @param project - true for the project's own config file
/// @param loaded - where the hooks and problems go
pub fn read_file_hooks(path: &Path, project: bool, loaded: &mut LoadedHooks) {
    let table = match std::fs::read_to_string(path).ok().and_then(|text| toml::from_str::<toml::Value>(&text).ok()) {
        Some(value) => value.get("hooks").cloned(),
        None => return,
    };
    let Some(toml::Value::Table(table)) = table else { return };
    for (key, value) in table {
        let Some(event) = HookEvent::parse(&key) else {
            if !matches!(key.as_str(), "enabled" | "max_stop_blocks" | "output_limit_chars") {
                loaded.problems.push(format!("{}: [hooks] has an unknown event `{key}`", path.display()));
            }
            continue;
        };
        let Some(list) = value.as_array() else {
            loaded.problems.push(format!("{}: hooks.{key} must be a list of tables, written [[hooks.{key}]]", path.display()));
            continue;
        };
        for (index, entry) in list.iter().enumerate() {
            match parse_hook(event, entry, index, path, project) {
                Ok(spec) => loaded.hooks.push(spec),
                Err(problem) => loaded.problems.push(format!("{}: {problem}", path.display())),
            }
        }
    }
}

/// Reads one `[[hooks.<event>]]` table.
/// @param event - the event the list is under
/// @param entry - the table
/// @param index - its position in the list, for a hook with no name
/// @param source - the config file
/// @param project - true for the project's own config file
fn parse_hook(event: HookEvent, entry: &toml::Value, index: usize, source: &Path, project: bool) -> Result<HookSpec, String> {
    let json: Value = serde_json::to_value(entry).map_err(|e| e.to_string())?;
    let name = json["name"].as_str().map(String::from).unwrap_or_else(|| format!("{} {}", event.key(), index + 1));
    let run = match &json["run"] {
        Value::String(text) if !text.trim().is_empty() => HookRun::Shell(text.clone()),
        Value::Array(items) if !items.is_empty() && items.iter().all(Value::is_string) => HookRun::Args(items.iter().filter_map(|i| i.as_str().map(String::from)).collect()),
        _ => return Err(format!("hook `{name}` under hooks.{} needs `run`, a command line or a list of arguments", event.key())),
    };
    let paths = match &json["paths"] {
        Value::String(one) => vec![one.clone()],
        Value::Array(items) => items.iter().filter_map(|i| i.as_str().map(String::from)).collect(),
        _ => Vec::new(),
    };
    let on_error = if json["on_error"].as_str() == Some("block") { OnError::Block } else { OnError::Warn };
    let text = |key: &str| json[key].as_str().filter(|s| !s.is_empty()).map(String::from);
    let flag = |key: &str| json[key].as_bool().unwrap_or(false);
    Ok(HookSpec { event, name, tool: text("tool"), command: text("command"), paths, run, timeout: json["timeout"].as_u64().unwrap_or(DEFAULT_HOOK_TIMEOUT).max(1), on_error, background: flag("background"), persistent: flag("persistent"), when_changed: flag("when_changed"), source: source.to_path_buf(), project })
}

/// The file that records which projects' hooks the person approved.
pub fn trust_file() -> PathBuf {
    umbra_home().join("trusted-hooks.json")
}

/// Reads the approval record: for each project folder, the hash of the hooks the person approved.
pub fn read_trusted() -> BTreeMap<String, String> {
    std::fs::read_to_string(trust_file()).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}

/// Records the person's approval of a project's hooks.
/// @param project - the project folder, as the key
/// @param hash - the hash of the project's hook definitions
pub fn write_trusted(project: &str, hash: &str) -> std::io::Result<()> {
    let mut record = read_trusted();
    record.insert(project.to_string(), hash.to_string());
    let path = trust_file();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::to_string_pretty(&record).unwrap_or_default())
}

/// Appends hook run records to `hooks.jsonl` in a session's folder.
/// @param file - the `hooks.jsonl` path
/// @param records - the records
pub fn append_records(file: &Path, records: &[HookRunRecord]) {
    if records.is_empty() {
        return;
    }
    let text: String = records.iter().filter_map(|r| serde_json::to_string(r).ok()).map(|line| line + "\n").collect();
    // A session_start hook runs before the session writes anything, so the folder may not exist.
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let written = std::fs::OpenOptions::new().create(true).append(true).open(file).and_then(|mut handle| std::io::Write::write_all(&mut handle, text.as_bytes()));
    if let Err(error) = written {
        eprintln!("umbra: could not write the hook record {}: {error}", file.display());
    }
}

/// Reads the hook run records of a session.
/// @param file - the `hooks.jsonl` path
pub fn read_records(file: &Path) -> Vec<HookRunRecord> {
    std::fs::read_to_string(file).unwrap_or_default().lines().filter_map(|line| serde_json::from_str(line).ok()).collect()
}
