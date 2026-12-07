use durparse::{parse_duration, DurationError};

fn main() {
    let ok = [("1h30m", 5400), ("45s", 45), ("2d4h", 187_200), ("  10m ", 600), ("0s", 0), ("1d1h1m1s", 90_061), ("007s", 7), ("1m1m", 120)];
    for (text, want) in ok {
        assert_eq!(parse_duration(text), Ok(want), "text {text:?}");
    }
    let bad = [
        ("", DurationError::Empty), ("   ", DurationError::Empty), ("x", DurationError::BadUnit('x')), ("5x", DurationError::BadUnit('x')),
        ("h", DurationError::BadNumber), ("30", DurationError::BadNumber), ("1h30", DurationError::BadNumber), ("h5m", DurationError::BadNumber),
        ("99999999999999999999s", DurationError::BadNumber), ("999999999999999999d", DurationError::BadNumber), ("1x2", DurationError::BadUnit('x')),
    ];
    for (text, want) in bad {
        assert_eq!(parse_duration(text), Err(want), "text {text:?}");
    }
    println!("ok");
}
