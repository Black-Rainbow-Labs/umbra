/// The ways a duration text can be rejected.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum DurationError {
    /// The text is empty.
    Empty,
    /// A letter that is not a known unit.
    BadUnit(char),
    /// A missing, misplaced or too large number.
    BadNumber,
}
