//! Calendar dates from Unix seconds, without a date library.

/// Returns the date of a Unix time as `YYYY-MM-DD`, in UTC.
/// @param seconds - seconds since the Unix epoch
pub fn day_string(seconds: f64) -> String {
    let (year, month, day) = civil_from_days((seconds / 86_400.0).floor() as i64);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Returns the number of whole days between a `YYYY-MM-DD` date and a Unix time, or 0 when the
/// date does not read.
/// @param day - the date
/// @param now_seconds - seconds since the Unix epoch
pub fn days_since(day: &str, now_seconds: f64) -> i64 {
    let parts: Vec<i64> = day.split('-').filter_map(|p| p.parse().ok()).collect();
    let [year, month, date] = parts[..] else { return 0 };
    ((now_seconds / 86_400.0).floor() as i64 - days_from_civil(year, month, date)).max(0)
}

/// Converts a day count since 1970-01-01 to a year, month and day (Howard Hinnant's algorithm).
/// @param days - days since the Unix epoch
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// Converts a year, month and day to a day count since 1970-01-01.
/// @param year - the year
/// @param month - the month, 1 to 12
/// @param day - the day of the month
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year.rem_euclid(400);
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_unix_time_reads_back_as_its_calendar_date_and_its_age_in_days() {
        assert_eq!(day_string(0.0), "1970-01-01");
        assert_eq!(day_string(1_795_000_000.0), "2026-11-18");
        assert_eq!(days_since("2026-11-18", 1_795_000_000.0 + 3.0 * 86_400.0), 3);
        assert_eq!(days_since("not a date", 0.0), 0);
    }
}
