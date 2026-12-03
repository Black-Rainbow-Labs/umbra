// Date helpers for the schedule code. Dates travel as "YYYY-MM-DD" text and are handled as
// Date objects at midnight UTC, so the machine time zone never matters.

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/**
 * Parses "YYYY-MM-DD" into a Date at midnight UTC.
 * @param text - the date text
 */
export function parseDate(text) {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * Formats a Date as "YYYY-MM-DD" in UTC.
 * @param date - the date
 */
export function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Returns a new Date that is `days` days after the given one (negative goes back).
 * @param date - the starting date
 * @param days - how many days to add
 */
export function addDays(date, days) {
  return new Date(date.getTime() + days * 86400000);
}

/**
 * Returns how many days a month has. The month is 1 to 12.
 * @param year - the year
 * @param month - the month, 1 to 12
 */
export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Returns the two letter weekday code of a date: SU, MO, TU, WE, TH, FR or SA.
 * @param date - the date
 */
export function weekdayCode(date) {
  return WEEKDAYS[date.getUTCDay()];
}
