// Five field cron helper: "minute hour day-of-month month day-of-week", all times in UTC.

/**
 * Expands one cron field into the set of numbers it allows. Supports "*", a number, a range
 * "a-b", a list "a,b,c", and steps "*\/n", "a-b/n" and "a/n" (a/n means a to max in steps of n).
 * Throws an Error when the text is malformed, a number is outside min to max, a range is
 * reversed, or a step is below 1.
 * @param {string} text - the field text
 * @param {number} min - lowest allowed value
 * @param {number} max - highest allowed value
 * @returns {Set<number>} the allowed values
 */
export function parseField(text, min, max) {
  throw new Error("not implemented");
}

/**
 * Tells whether a date (read in UTC, seconds ignored) matches a cron expression. Day of week
 * is 0 to 7 where 0 and 7 are Sunday. When both day-of-month and day-of-week are restricted
 * (their text does not start with "*"), a day matches when either one matches. Throws an Error
 * for an expression that does not have exactly five fields or has a bad field.
 * @param {string} expr - the cron expression
 * @param {Date} date - the date to test
 * @returns {boolean} true when the date matches
 */
export function matches(expr, date) {
  throw new Error("not implemented");
}

/**
 * Returns the first minute strictly after `from` that matches the expression, as a new Date with
 * zero seconds and milliseconds. Returns null when nothing matches in the next 8 years (for
 * example "0 0 31 4 *"). Throws an Error for an invalid expression.
 * @param {string} expr - the cron expression
 * @param {Date} from - the starting point, not included
 * @returns {Date|null} the next matching minute
 */
export function nextRun(expr, from) {
  throw new Error("not implemented");
}
