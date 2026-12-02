// The timeparse part of the scheduler.
import { SchedulerError } from "./state.mjs";


const DURATION_UNITS = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000, w: 604800000 };


/**
 * Parses a duration such as `1h30m`, `45s` or `250ms` into milliseconds.
 * @param text - the duration text
 */
export function parseDuration(text) {
  const source = String(text).trim();
  const pattern = /(\d+)(ms|s|m|h|d|w)/g;
  let total = 0;
  let consumed = 0;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index !== consumed) break;
    total += Number(match[1]) * DURATION_UNITS[match[2]];
    consumed = pattern.lastIndex;
  }
  if (consumed === 0 || consumed !== source.length) throw new SchedulerError("BAD_DURATION", `cannot parse duration: ${text}`);
  return total;
}


/**
 * Formats milliseconds as the shortest duration text, such as 5400000 as `1h30m`.
 * @param ms - milliseconds
 */
export function formatDuration(ms) {
  if (ms === 0) return "0s";
  const parts = [];
  let rest = ms;
  for (const [unit, size] of [["w", 604800000], ["d", 86400000], ["h", 3600000], ["m", 60000], ["s", 1000], ["ms", 1]]) {
    const count = Math.floor(rest / size);
    if (count > 0) parts.push(`${count}${unit}`);
    rest -= count * size;
  }
  return parts.join("");
}


/**
 * Parses an interval schedule such as `every 5m` into milliseconds, or returns null for other text.
 * @param text - schedule text
 */
export function parseInterval(text) {
  const match = /^every\s+(.+)$/i.exec(String(text).trim());
  return match ? parseDuration(match[1]) : null;
}


const CRON_FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "dom", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "dow", min: 0, max: 6 },
];


const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];


const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];


const CRON_ALIASES = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};


/**
 * Converts one cron value (a number or a month or day name) to a number.
 * @param token - the text of the value
 * @param spec - the field definition
 */
function cronValue(token, spec) {
  let value;
  if (spec.name === "month" && MONTH_NAMES.includes(token.toLowerCase())) value = MONTH_NAMES.indexOf(token.toLowerCase()) + 1;
  else if (spec.name === "dow" && DAY_NAMES.includes(token.toLowerCase())) value = DAY_NAMES.indexOf(token.toLowerCase());
  else if (/^\d+$/.test(token)) value = Number(token);
  else throw new SchedulerError("BAD_CRON", `bad ${spec.name} value: ${token}`);
  if (spec.name === "dow" && value === 7) value = 0;
  if (value < spec.min || value > spec.max + (spec.name === "dow" ? 1 : 0)) throw new SchedulerError("BAD_CRON", `${spec.name} out of range: ${token}`);
  return value;
}


/**
 * Parses one comma separated cron field into a sorted list of allowed numbers.
 * @param text - the field text, for example `*\/15` or `1-5,10`
 * @param spec - the field definition
 */
function parseCronField(text, spec) {
  const allowed = new Set();
  for (const part of text.split(",")) {
    const [rangeText, stepText] = part.split("/");
    const step = stepText === undefined ? 1 : Number(stepText);
    if (!Number.isInteger(step) || step < 1) throw new SchedulerError("BAD_CRON", `bad step in ${spec.name}: ${part}`);
    let from = spec.min;
    let to = spec.max;
    if (rangeText !== "*") {
      const [a, b] = rangeText.split("-");
      from = cronValue(a, spec);
      to = b === undefined ? (stepText === undefined ? from : spec.max) : cronValue(b, spec);
    }
    if (from > to) throw new SchedulerError("BAD_CRON", `backwards range in ${spec.name}: ${part}`);
    for (let v = from; v <= to; v += step) allowed.add(spec.name === "dow" && v === 7 ? 0 : v);
  }
  return [...allowed].sort((x, y) => x - y);
}


/**
 * Parses a five field cron expression or an alias such as @daily into a cron object.
 * @param expression - the cron text
 */
export function parseCron(expression) {
  const text = CRON_ALIASES[String(expression).trim().toLowerCase()] || String(expression).trim();
  const fields = text.split(/\s+/);
  if (fields.length !== 5) throw new SchedulerError("BAD_CRON", `a cron expression needs 5 fields: ${expression}`);
  const cron = { source: text };
  CRON_FIELDS.forEach((spec, i) => {
    cron[spec.name] = new Set(parseCronField(fields[i], spec));
  });
  cron.domStar = fields[2] === "*";
  cron.dowStar = fields[4] === "*";
  return cron;
}
