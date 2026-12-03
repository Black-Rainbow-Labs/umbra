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
  const values = new Set();
  for (const part of String(text).split(",")) {
    const match = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part);
    if (!match) throw new Error(`invalid cron field: ${text}`);
    const step = match[2] === undefined ? 1 : Number(match[2]);
    if (step < 1) throw new Error(`invalid cron step: ${text}`);
    let [low, high] = match[1] === "*" ? [min, max] : match[1].split("-").map(Number);
    if (high === undefined) high = match[2] === undefined ? low : max;
    if (low < min || high > max || low > high) throw new Error(`cron field out of range: ${text}`);
    for (let value = low; value <= high; value += step) values.add(value);
  }
  return values;
}

/**
 * Compiles an expression into one set of allowed values per field.
 * @param {string} expr - the cron expression
 * @returns {object} the sets and the two star flags
 */
function compile(expr) {
  const fields = String(expr).trim().split(/\s+/);
  if (fields.length !== 5) throw new Error(`cron expression needs 5 fields: ${expr}`);
  const dow = new Set([...parseField(fields[4], 0, 7)].map((v) => v % 7));
  return {
    minute: parseField(fields[0], 0, 59), hour: parseField(fields[1], 0, 23), dom: parseField(fields[2], 1, 31),
    month: parseField(fields[3], 1, 12), dow, domStar: fields[2].startsWith("*"), dowStar: fields[4].startsWith("*"),
  };
}

/**
 * Tells whether the day of a date matches the day-of-month and day-of-week fields.
 * @param {object} compiled - the compiled expression
 * @param {Date} date - the date to test
 * @returns {boolean} true when the day matches
 */
function dayMatches(compiled, date) {
  const domOk = compiled.dom.has(date.getUTCDate());
  const dowOk = compiled.dow.has(date.getUTCDay());
  return !compiled.domStar && !compiled.dowStar ? domOk || dowOk : domOk && dowOk;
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
  const compiled = compile(expr);
  return compiled.month.has(date.getUTCMonth() + 1) && dayMatches(compiled, date) && compiled.hour.has(date.getUTCHours()) && compiled.minute.has(date.getUTCMinutes());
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
  const compiled = compile(expr);
  const t = new Date(from.getTime());
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(t.getUTCMinutes() + 1);
  const limit = from.getTime() + 8 * 366 * 86400000;
  while (t.getTime() <= limit) {
    if (!compiled.month.has(t.getUTCMonth() + 1)) { t.setUTCMonth(t.getUTCMonth() + 1, 1); t.setUTCHours(0, 0, 0, 0); continue; }
    if (!dayMatches(compiled, t)) { t.setUTCDate(t.getUTCDate() + 1); t.setUTCHours(0, 0, 0, 0); continue; }
    if (!compiled.hour.has(t.getUTCHours())) { t.setUTCHours(t.getUTCHours() + 1, 0, 0, 0); continue; }
    if (!compiled.minute.has(t.getUTCMinutes())) { t.setUTCMinutes(t.getUTCMinutes() + 1, 0, 0); continue; }
    return t;
  }
  return null;
}
