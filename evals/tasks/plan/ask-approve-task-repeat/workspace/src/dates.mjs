import { UsageError } from "./errors.mjs";

/**
 * Returns the date `days` days after `date`, both as YYYY-MM-DD.
 * @param date - the start date as YYYY-MM-DD
 * @param days - a whole number of days
 */
export function addDays(date, days) {
  const moved = new Date(`${date}T00:00:00Z`);
  moved.setUTCDate(moved.getUTCDate() + days);
  return moved.toISOString().slice(0, 10);
}

/**
 * True when the text is a real calendar date written as YYYY-MM-DD.
 * @param text - the text to check
 */
export function isDate(text) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text || "") && !Number.isNaN(Date.parse(`${text}T00:00:00Z`));
}

/**
 * Parses a number of days that must be a whole number of at least 1, or throws a UsageError naming the option.
 * @param value - the text given for the option
 * @param option - the option name, for the error message
 */
export function parseWholeDays(value, option) {
  if (!/^\d+$/.test(String(value)) || Number(value) < 1) throw new UsageError(`${option} must be a whole number of at least 1`);
  return Number(value);
}
