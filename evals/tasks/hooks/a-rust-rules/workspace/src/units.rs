use crate::error::DurationError;

/// Returns how many seconds one unit letter stands for: s, m, h or d.
pub fn unit_seconds(unit: char) -> Option<u64> {
    match unit {
        's' => Some(1),
        'm' => Some(60),
        'h' => Some(3600),
        'd' => Some(86_400),
        _ => None,
    }
}
