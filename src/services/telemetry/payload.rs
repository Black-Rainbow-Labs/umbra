//! GA4 Measurement Protocol bodies for telemetry contract v2. Pure functions with no network, no
//! files and no threads, so the tests can check every body against the contract.
//!
//! GA4's limits: 25 events a request, names of 40 characters, string values of 100. A body that
//! breaks one is answered with a 2xx and dropped, so the limits are kept here.

use serde_json::{json, Map, Value};

use crate::models::telemetry::{Breadcrumb, Category, ErrorKind, Launch, Tally};

/// The Measurement Protocol stream "Umbra App (Measurement Protocol)" of GA4 property 566704705.
pub const MEASUREMENT_ID: &str = "G-STE1WSH6V3";
/// The stream's API secret. It can only send events to this stream and reads nothing.
pub const API_SECRET: &str = "PsMIU4T7Ro6q0cLkFDE2xg";
/// Where a request goes.
pub const ENDPOINT: &str = "https://www.google-analytics.com/mp/collect";

/// The product id from the analytics catalog.
pub const APP: &str = "umbra";
/// How Umbra is packaged.
pub const FORMAT: &str = "cli";
/// The contract version.
pub const SCHEMA: i64 = 2;
/// The most events one request may carry.
pub const MOST_EVENTS: usize = 25;
/// The longest string value GA4 keeps.
const MOST_VALUE_CHARS: usize = 100;

/// The ids and facts every request carries.
#[derive(Debug, Clone, Default)]
pub struct Context {
    pub client_id: String,
    /// Unix time in seconds that this process's telemetry started.
    pub session_id: i64,
    pub version: String,
    /// True adds GA4's `debug_mode` to every event.
    pub debug: bool,
}

/// The `platform` value for the operating system Umbra was built for.
pub fn platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

/// The processor architecture for the `arch` user property.
fn arch() -> &'static str {
    if cfg!(target_arch = "aarch64") { "aarch64" } else { "x86_64" }
}

/// The `install_age` bucket for the days since `id.txt` was made.
/// @param days - whole days since the client id was made
pub fn install_age(days: u64) -> &'static str {
    match days {
        0 => "d0",
        1..=6 => "d1_6",
        7..=29 => "d7_29",
        _ => "d30_plus",
    }
}

/// One event with the four parameters every contract v2 event carries, then its own.
/// @param name - the event name
/// @param own - the event's own parameters, in order
pub fn event(name: &str, own: Vec<(&str, Value)>) -> Value {
    let mut params = Map::new();
    params.insert("app".into(), json!(APP));
    params.insert("platform".into(), json!(platform()));
    params.insert("format".into(), json!(FORMAT));
    params.insert("schema".into(), json!(SCHEMA));
    for (key, value) in own {
        let value = match value {
            Value::String(text) => Value::String(text.chars().take(MOST_VALUE_CHARS).collect()),
            other => other,
        };
        params.insert(key.to_string(), value);
    }
    json!({ "name": name, "params": params })
}

/// The `app_open` event.
/// @param launch - how Umbra was started
/// @param age - the `install_age` bucket
pub fn app_open_event(launch: Launch, age: &str) -> Value {
    event("app_open", vec![("launch", json!(launch.name())), ("install_age", json!(age))])
}

/// The `app_close` event, carrying the time the process ran.
/// @param engaged_ms - milliseconds since telemetry started
pub fn app_close_event(engaged_ms: i64) -> Value {
    event("app_close", vec![("engagement_time_msec", json!(engaged_ms.max(1)))])
}

/// The `app_crash` event an earlier process's crash leaves for the next start.
/// @param crumb - the breadcrumb that process wrote
pub fn app_crash_event(crumb: &Breadcrumb) -> Value {
    let mut own = vec![("uses", json!(1))];
    for (key, value) in [("last_feature", &crumb.feature), ("last_category", &crumb.category), ("last_panel", &crumb.panel)] {
        if !value.is_empty() {
            own.push((key, json!(value)));
        }
    }
    event("app_crash", own)
}

/// The `feature` event for one feature's uses.
/// @param category - the feature's group
/// @param feature - the feature name from a fixed list in code
/// @param uses - how many uses the event stands for
/// @param errors - how many of them failed
pub fn feature_event(category: Category, feature: &str, uses: i64, errors: i64) -> Value {
    event("feature", vec![("category", json!(category.name())), ("feature", json!(feature)), ("uses", json!(uses)), ("errors", json!(errors))])
}

/// The `feature_error` event for one feature's failures of one kind.
/// @param category - the feature's group
/// @param feature - the feature name from a fixed list in code
/// @param kind - why the uses failed
/// @param uses - how many uses failed this way
pub fn feature_error_event(category: Category, feature: &str, kind: ErrorKind, uses: i64) -> Value {
    event("feature_error", vec![("category", json!(category.name())), ("feature", json!(feature)), ("kind", json!(kind.name())), ("uses", json!(uses))])
}

/// One `feature` event for each counted feature and one `feature_error` event for each feature
/// and kind that failed.
/// @param tally - the uses counted since the last send
pub fn tally_events(tally: &Tally) -> Vec<Value> {
    let mut events = Vec::new();
    for ((category, feature), counts) in tally {
        events.push(feature_event(*category, feature, counts.uses, counts.errors));
        for (kind, uses) in &counts.kinds {
            events.push(feature_error_event(*category, feature, *kind, *uses));
        }
    }
    events
}

/// Adds the session id, an engagement time and the debug flag to one event.
/// @param event - the event
/// @param context - the ids of this process
fn with_session(mut event: Value, context: &Context) -> Value {
    if let Some(params) = event.get_mut("params").and_then(Value::as_object_mut) {
        params.insert("session_id".into(), json!(context.session_id.to_string()));
        params.entry("engagement_time_msec").or_insert(json!(1));
        if context.debug {
            params.insert("debug_mode".into(), json!(1));
        }
    }
    event
}

/// One request body for up to 25 events.
/// @param context - the ids of this process
/// @param chunk - the events
/// @param timestamp - when they happened, in microseconds since the epoch
fn body_for(context: &Context, chunk: &[Value], timestamp: i64) -> String {
    json!({
        "client_id": context.client_id,
        "timestamp_micros": timestamp,
        "user_properties": {
            "app_version": { "value": context.version },
            "os": { "value": platform() },
            "arch": { "value": arch() }
        },
        "events": chunk
    })
    .to_string()
}

/// The request bodies for a list of events, 25 events a body.
/// @param context - the ids of this process
/// @param events - the events in order
/// @param timestamp - when they happened, in microseconds since the epoch
pub fn make_bodies(context: &Context, events: &[Value], timestamp: i64) -> Vec<String> {
    let stamped: Vec<Value> = events.iter().cloned().map(|e| with_session(e, context)).collect();
    stamped.chunks(MOST_EVENTS).map(|chunk| body_for(context, chunk, timestamp)).collect()
}

/// The time now in microseconds since the Unix epoch.
pub fn now_micros() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_micros() as i64).unwrap_or(0)
}

/// The `timestamp_micros` of a body, or 0.
/// @param body - a request body
pub fn timestamp_of(body: &str) -> i64 {
    serde_json::from_str::<Value>(body).ok().and_then(|v| v["timestamp_micros"].as_i64()).unwrap_or(0)
}

/// The address a body is posted to, with the stream's id and secret.
/// @param base - the endpoint, or a test server's address
pub fn url_for(base: &str) -> String {
    format!("{base}?measurement_id={MEASUREMENT_ID}&api_secret={API_SECRET}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_age_buckets_follow_the_contract() {
        assert_eq!([install_age(0), install_age(1), install_age(6), install_age(7), install_age(29), install_age(30)], ["d0", "d1_6", "d1_6", "d7_29", "d7_29", "d30_plus"]);
    }

    #[test]
    fn a_body_holds_at_most_25_events() {
        let events: Vec<Value> = (0..30).map(|_| app_close_event(5)).collect();
        let bodies = make_bodies(&Context { client_id: "c".into(), session_id: 1, version: "1".into(), debug: true }, &events, 7);
        assert_eq!(bodies.len(), 2);
        let first: Value = serde_json::from_str(&bodies[0]).unwrap();
        assert_eq!(first["events"].as_array().unwrap().len(), 25);
        assert_eq!(first["events"][0]["params"]["debug_mode"], 1);
        assert_eq!(timestamp_of(&bodies[1]), 7);
    }
}
