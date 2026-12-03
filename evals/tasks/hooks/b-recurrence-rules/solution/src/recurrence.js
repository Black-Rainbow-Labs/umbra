// Recurring dates for the schedule code. See README.md for what the rules mean.

import { parseDate, formatDate, addDays, daysInMonth, weekdayCode } from "./dates.js";

const MAX_DAYS = 3650;
const DAY_MS = 86400000;

/**
 * Returns the Monday of the week a date is in.
 * @param date - the date
 */
function mondayOf(date) {
  return addDays(date, -((date.getUTCDay() + 6) % 7));
}

/**
 * Builds a date in a month, using the last day of the month when the month is too short.
 * @param year - the year
 * @param month - the month, 1 to 12 (values past 12 roll into the next year)
 * @param day - the wanted day of the month
 */
function clampedDate(year, month, day) {
  const base = new Date(Date.UTC(year, month - 1, 1));
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() + 1;
  return new Date(Date.UTC(y, m - 1, Math.min(day, daysInMonth(y, m))));
}

/**
 * Lists the dates of a daily or weekly rule between start and the last date, before any adjustment.
 * @param rule - the recurrence rule
 * @param first - the start date
 * @param last - the last date to generate
 */
function dayBasedDates(rule, first, last) {
  const interval = rule.interval || 1;
  const days = rule.days || [weekdayCode(first)];
  const found = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const daysSince = Math.round((d - first) / DAY_MS);
    if (rule.freq === "daily") {
      if (daysSince % interval === 0) found.push(d);
      continue;
    }
    const weeks = Math.round((mondayOf(d) - mondayOf(first)) / (7 * DAY_MS));
    if (weeks % interval === 0 && days.includes(weekdayCode(d))) found.push(d);
  }
  return found;
}

/**
 * Lists the dates of a monthly or yearly rule from start to the last date, before any adjustment.
 * @param rule - the recurrence rule
 * @param first - the start date
 * @param last - the last date to generate
 */
function monthBasedDates(rule, first, last) {
  const interval = rule.interval || 1;
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth() + 1;
  const found = [];
  for (let k = 0; ; k += 1) {
    const date = rule.freq === "yearly"
      ? clampedDate(year + k * interval, month, first.getUTCDate())
      : clampedDate(year, month + k * interval, rule.day || first.getUTCDate());
    if (date > last) break;
    if (date >= first) found.push(date);
  }
  return found;
}

/**
 * Moves a weekend date as the rule says. Returns null when the date is dropped.
 * @param date - the date
 * @param weekend - "next", "prev", "skip" or undefined
 */
function shiftWeekend(date, weekend) {
  const code = weekdayCode(date);
  if (!weekend || (code !== "SA" && code !== "SU")) return date;
  if (weekend === "skip") return null;
  if (weekend === "next") return addDays(date, code === "SA" ? 2 : 1);
  return addDays(date, code === "SA" ? -1 : -2);
}

/**
 * Returns the first `count` dates a recurrence rule produces on or after `start`.
 * @param rule - the recurrence rule
 * @param start - the first possible date, "YYYY-MM-DD"
 * @param count - how many dates to return at most
 */
export function occurrences(rule, start, count) {
  const first = parseDate(start);
  let horizon = addDays(first, MAX_DAYS);
  if (rule.until && parseDate(rule.until) < horizon) horizon = parseDate(rule.until);
  const raw = rule.freq === "daily" || rule.freq === "weekly" ? dayBasedDates(rule, first, addDays(horizon, 2)) : monthBasedDates(rule, first, addDays(horizon, 2));
  const exclude = new Set(rule.exclude || []);
  const kept = new Set();
  for (const date of raw) {
    const moved = shiftWeekend(date, rule.weekend);
    if (!moved || moved < first || moved > horizon) continue;
    if (!exclude.has(formatDate(moved))) kept.add(formatDate(moved));
  }
  return [...kept].sort().slice(0, count);
}
