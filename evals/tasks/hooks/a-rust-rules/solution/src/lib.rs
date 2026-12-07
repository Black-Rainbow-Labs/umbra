//! Parsing of short duration texts.

pub mod error;
pub mod units;

pub use error::DurationError;
pub use units::{parse_duration, unit_seconds};
