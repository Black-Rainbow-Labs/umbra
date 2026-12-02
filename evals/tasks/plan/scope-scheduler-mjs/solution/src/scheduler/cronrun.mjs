// The cronrun part of the scheduler.
import { formatDuration } from "./timeparse.mjs";
import { getJob } from "./state.mjs";


/**
 * Tells whether the day of a date satisfies the day of month and day of week fields.
 * @param cron - a parsed cron
 * @param date - the date to test
 */
function dayMatches(cron, date) {
  const domOk = cron.dom.has(date.getUTCDate());
  const dowOk = cron.dow.has(date.getUTCDay());
  if (!cron.domStar && !cron.dowStar) return domOk || dowOk;
  return domOk && dowOk;
}


/**
 * Tells whether a cron fires at the minute of the given date.
 * @param cron - a parsed cron
 * @param date - the date to test
 */
export function cronMatches(cron, date) {
  return cron.minute.has(date.getUTCMinutes()) && cron.hour.has(date.getUTCHours()) && cron.month.has(date.getUTCMonth() + 1) && dayMatches(cron, date);
}


/**
 * Returns the first time after `from` that the cron fires, in UTC, or null within five years.
 * @param cron - a parsed cron
 * @param from - Date to start after
 */
export function nextCronRun(cron, from) {
  let t = new Date(Math.floor(from.getTime() / 60000) * 60000 + 60000);
  const limit = t.getTime() + 5 * 366 * 86400000;
  while (t.getTime() <= limit) {
    const y = t.getUTCFullYear();
    const mo = t.getUTCMonth();
    const d = t.getUTCDate();
    const h = t.getUTCHours();
    if (!cron.month.has(mo + 1)) t = new Date(Date.UTC(y, mo + 1, 1));
    else if (!dayMatches(cron, t)) t = new Date(Date.UTC(y, mo, d + 1));
    else if (!cron.hour.has(h)) t = new Date(Date.UTC(y, mo, d, h + 1));
    else if (!cron.minute.has(t.getUTCMinutes())) t = new Date(t.getTime() + 60000);
    else return t;
  }
  return null;
}


/**
 * Returns the next several times a cron fires.
 * @param cron - a parsed cron
 * @param from - Date to start after
 * @param count - how many times to return
 */
export function nextCronRuns(cron, from, count) {
  const runs = [];
  let cursor = from;
  while (runs.length < count) {
    const next = nextCronRun(cron, cursor);
    if (!next) break;
    runs.push(next);
    cursor = next;
  }
  return runs;
}


/**
 * Describes a cron in short words, such as `every 15 minutes` or `at 02:30`.
 * @param cron - a parsed cron
 */
export function describeCron(cron) {
  const minutes = [...cron.minute];
  const hours = [...cron.hour];
  if (cron.source === "* * * * *") return "every minute";
  if (hours.length === 24 && minutes.length === 1) return `every hour at minute ${minutes[0]}`;
  if (hours.length === 24 && minutes.length > 1 && 60 % minutes.length === 0) return `every ${60 / minutes.length} minutes`;
  if (hours.length === 1 && minutes.length === 1) return `at ${String(hours[0]).padStart(2, "0")}:${String(minutes[0]).padStart(2, "0")}`;
  return cron.source;
}


/**
 * Describes the schedule of a registered job in short words.
 * @param name - the job name
 */
export function describeJobSchedule(name) {
  const job = getJob(name);
  return job.cron ? describeCron(job.cron) : `every ${formatDuration(job.intervalMs)}`;
}


/**
 * Works out when a job runs next after a moment, from its cron or its interval.
 * @param job - a registered job
 * @param from - Date to start after
 */
export function computeNextRun(job, from) {
  if (job.cron) return nextCronRun(job.cron, from);
  return new Date(from.getTime() + job.intervalMs);
}
