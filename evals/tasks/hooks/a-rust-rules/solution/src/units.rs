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

/// Adds one number and unit part to a running total, failing on a missing number or overflow.
fn add_part(total: u64, number: Option<u64>, seconds: u64) -> Result<u64, DurationError> {
    let count = number.ok_or(DurationError::BadNumber)?;
    count
        .checked_mul(seconds)
        .and_then(|part| total.checked_add(part))
        .ok_or(DurationError::BadNumber)
}

/// Parses texts such as "1h30m" or "45s" into a number of seconds.
pub fn parse_duration(input: &str) -> Result<u64, DurationError> {
    let text = input.trim();
    if text.is_empty() {
        return Err(DurationError::Empty);
    }
    let mut total: u64 = 0;
    let mut number: Option<u64> = None;
    for c in text.chars() {
        if let Some(digit) = c.to_digit(10) {
            let next = number
                .unwrap_or(0)
                .checked_mul(10)
                .and_then(|n| n.checked_add(u64::from(digit)))
                .ok_or(DurationError::BadNumber)?;
            number = Some(next);
        } else {
            let seconds = unit_seconds(c).ok_or(DurationError::BadUnit(c))?;
            total = add_part(total, number.take(), seconds)?;
        }
    }
    if number.is_some() {
        return Err(DurationError::BadNumber);
    }
    Ok(total)
}
