//! Whether this process sends usage statistics. `UMBRA_TELEMETRY` is `off`, `on` or `debug`. Umbra
//! never sends when `CI` is set or under its own evals (`UMBRA_EVAL`), whatever the switch says. A
//! process cargo started (a test, or `cargo run`) and a config with `telemetry.enabled = false`
//! send only when the switch says `on` or `debug`.

/// The environment variable that turns telemetry off, on, or to debug mode.
pub const ENV_SWITCH: &str = "UMBRA_TELEMETRY";
/// The environment variable that replaces the endpoint, for a test's own server.
pub const ENV_URL: &str = "UMBRA_TELEMETRY_URL";
/// The environment variable Umbra's eval harness sets on every run it starts.
pub const ENV_EVAL: &str = "UMBRA_EVAL";

/// What this process does with usage statistics.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Off,
    On,
    /// On, with GA4's `debug_mode`, a copy of each body in `sent.jsonl`, and a line for each post.
    Debug,
}

/// The parts of the environment the decision reads.
#[derive(Debug, Clone, Default)]
pub struct Environment {
    /// The value of `UMBRA_TELEMETRY`, or empty.
    pub switch: String,
    /// `CI` is set to something other than empty, `0` or `false`.
    pub ci: bool,
    /// `UMBRA_EVAL` is set.
    pub eval: bool,
    /// Cargo started this process: `CARGO_MANIFEST_DIR` or `CARGO` is set.
    pub cargo: bool,
}

impl Environment {
    /// Reads the real environment.
    pub fn read() -> Environment {
        let var = |name: &str| std::env::var(name).unwrap_or_default();
        let ci = var("CI");
        Environment { switch: var(ENV_SWITCH), ci: !ci.is_empty() && ci != "0" && !ci.eq_ignore_ascii_case("false"), eval: std::env::var_os(ENV_EVAL).is_some(), cargo: std::env::var_os("CARGO_MANIFEST_DIR").is_some() || std::env::var_os("CARGO").is_some() }
    }
}

/// Decides what this process does.
/// @param environment - the environment variables that matter
/// @param config_enabled - the value of `telemetry.enabled` in the config files
pub fn decide(environment: &Environment, config_enabled: bool) -> Mode {
    if environment.ci || environment.eval {
        return Mode::Off;
    }
    match environment.switch.trim().to_lowercase().as_str() {
        "off" | "0" | "false" | "no" => Mode::Off,
        "debug" => Mode::Debug,
        "on" | "1" | "true" | "yes" => Mode::On,
        _ if environment.cargo || !config_enabled => Mode::Off,
        _ => Mode::On,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An environment with only the switch set.
    fn with_switch(switch: &str) -> Environment {
        Environment { switch: switch.into(), ..Default::default() }
    }

    #[test]
    fn the_switch_turns_it_off_on_or_to_debug() {
        assert_eq!(decide(&with_switch(""), true), Mode::On);
        assert_eq!(decide(&with_switch("off"), true), Mode::Off);
        assert_eq!(decide(&with_switch("debug"), false), Mode::Debug);
        assert_eq!(decide(&with_switch(""), false), Mode::Off);
    }

    #[test]
    fn ci_and_evals_always_win_and_cargo_needs_the_switch() {
        assert_eq!(decide(&Environment { switch: "on".into(), ci: true, ..Default::default() }, true), Mode::Off);
        assert_eq!(decide(&Environment { switch: "debug".into(), eval: true, ..Default::default() }, true), Mode::Off);
        assert_eq!(decide(&Environment { cargo: true, ..Default::default() }, true), Mode::Off);
        assert_eq!(decide(&Environment { switch: "on".into(), cargo: true, ..Default::default() }, true), Mode::On);
    }
}
