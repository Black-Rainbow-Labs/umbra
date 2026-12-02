// A small job scheduler: cron schedules, retry policies, a registry of jobs, a run loop and events.

// ----------------------------------------------------------------------------
// Shared state: the clock, the sleep function, the job registry, listeners, counters
// ----------------------------------------------------------------------------

const state = {
  clock: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  jobs: new Map(),
  listeners: new Map(),
  nextJobId: 1,
  randomSeed: 12345,
  stats: { started: 0, succeeded: 0, failed: 0, retried: 0, timedOut: 0 },
};

/** Error raised for invalid schedules, jobs and policies; `code` says which kind. */
export class SchedulerError extends Error {
  /**
   * Builds the error.
   * @param code - short machine readable code such as BAD_CRON or UNKNOWN_JOB
   * @param message - human readable description
   */
  constructor(code, message) {
    super(message);
    this.name = "SchedulerError";
    this.code = code;
  }
}

/**
 * Replaces the function the scheduler reads the current time from.
 * @param fn - function returning milliseconds since the epoch
 */
export function setClock(fn) {
  if (typeof fn !== "function") throw new SchedulerError("BAD_CLOCK", "clock must be a function");
  state.clock = fn;
}

/**
 * Replaces the function the scheduler waits with between retries.
 * @param fn - function taking milliseconds and returning a promise
 */
export function setSleep(fn) {
  state.sleep = fn;
}

/** Returns the current time as a Date, read from the scheduler's clock. */
export function now() {
  return new Date(state.clock());
}

/** Clears the registry, the listeners, the counters and the random seed; the clock and sleep are restored. */
export function resetState() {
  state.clock = () => Date.now();
  state.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  state.jobs.clear();
  state.listeners.clear();
  state.nextJobId = 1;
  state.randomSeed = 12345;
  for (const key of Object.keys(state.stats)) state.stats[key] = 0;
}

/**
 * Subscribes a function to an event name.
 * @param name - event name such as job:start
 * @param fn - listener called with the event payload
 */
export function on(name, fn) {
  if (!state.listeners.has(name)) state.listeners.set(name, []);
  state.listeners.get(name).push(fn);
  return () => off(name, fn);
}

/**
 * Removes a listener added with on.
 * @param name - event name
 * @param fn - the same function passed to on
 */
export function off(name, fn) {
  const list = state.listeners.get(name) || [];
  const index = list.indexOf(fn);
  if (index >= 0) list.splice(index, 1);
}

/**
 * Subscribes a function that runs once and then removes itself.
 * @param name - event name
 * @param fn - listener
 */
export function once(name, fn) {
  const remove = on(name, (payload) => {
    remove();
    fn(payload);
  });
  return remove;
}

/**
 * Calls every listener of an event with a payload; a listener that throws does not stop the others.
 * @param name - event name
 * @param payload - value handed to the listeners
 */
export function emit(name, payload) {
  for (const fn of [...(state.listeners.get(name) || [])]) {
    try {
      fn(payload);
    } catch (error) {
      // a listener that throws must not stop the other listeners
    }
  }
}

/** Returns how many listeners an event has. */
export function listenerCount(name) {
  return (state.listeners.get(name) || []).length;
}

/**
 * Returns a copy of the counters.
 */
export function getStats() {
  return { ...state.stats };
}

// ----------------------------------------------------------------------------
// Durations
// ----------------------------------------------------------------------------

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

// ----------------------------------------------------------------------------
// Cron expressions
// ----------------------------------------------------------------------------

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
 * Returns the next several run times of a registered job, starting with its scheduled next run.
 * @param name - the job name
 * @param count - how many times to return
 */
export function nextRunsOfJob(name, count) {
  const job = getJob(name);
  const runs = [];
  let cursor = job.nextRunAt;
  while (cursor && runs.length < count) {
    runs.push(cursor);
    cursor = computeNextRun(job, cursor);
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

// ----------------------------------------------------------------------------
// Retry policies and backoff
// ----------------------------------------------------------------------------

const BACKOFF_KINDS = ["none", "fixed", "linear", "exponential", "jitter"];

/** Returns a random number in [0, 1) from the scheduler's seeded generator, so jitter is repeatable. */
function seededRandom() {
  state.randomSeed = (state.randomSeed + 0x6d2b79f5) >>> 0;
  let t = state.randomSeed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Validates a retry policy and fills in defaults.
 * @param policy - { attempts, kind, delayMs, maxDelayMs, retryOn }
 */
export function normalizeRetryPolicy(policy = {}) {
  const result = { attempts: 1, kind: "none", delayMs: 1000, maxDelayMs: 300000, retryOn: null, ...policy };
  if (!Number.isInteger(result.attempts) || result.attempts < 1) throw new SchedulerError("BAD_RETRY", "attempts must be a whole number of at least 1");
  if (!BACKOFF_KINDS.includes(result.kind)) throw new SchedulerError("BAD_RETRY", `unknown backoff kind: ${result.kind}`);
  if (typeof result.delayMs === "string") result.delayMs = parseDuration(result.delayMs);
  if (typeof result.maxDelayMs === "string") result.maxDelayMs = parseDuration(result.maxDelayMs);
  return result;
}

/**
 * Returns how long to wait before the given retry (1 is the first retry).
 * @param policy - a normalized retry policy
 * @param retryNumber - 1 for the first retry, 2 for the second, and so on
 */
export function backoffDelay(policy, retryNumber) {
  let delay = 0;
  if (policy.kind === "fixed") delay = policy.delayMs;
  else if (policy.kind === "linear") delay = policy.delayMs * retryNumber;
  else if (policy.kind === "exponential") delay = policy.delayMs * 2 ** (retryNumber - 1);
  else if (policy.kind === "jitter") delay = Math.floor(policy.delayMs * 2 ** (retryNumber - 1) * (0.5 + seededRandom() / 2));
  return Math.min(delay, policy.maxDelayMs);
}

/**
 * Tells whether a failed attempt should be retried.
 * @param policy - a normalized retry policy
 * @param attempt - the attempt that just failed, starting at 1
 * @param error - the error it threw
 */
export function shouldRetry(policy, attempt, error) {
  if (attempt >= policy.attempts) return false;
  if (typeof policy.retryOn === "function") return Boolean(policy.retryOn(error));
  return true;
}

/**
 * Returns the delays a policy would wait for all its retries, for display.
 * @param policy - a normalized retry policy
 */
export function describeBackoff(policy) {
  const delays = [];
  for (let n = 1; n < policy.attempts; n += 1) delays.push(backoffDelay({ ...policy, kind: policy.kind === "jitter" ? "exponential" : policy.kind }, n));
  return delays.map(formatDuration);
}

/**
 * Describes the retry delays of a registered job, for display.
 * @param name - the job name
 */
export function describeJobBackoff(name) {
  const job = getJob(name);
  return job.retry.attempts === 1 ? "no retries" : describeBackoff(job.retry).join(", ");
}

// ----------------------------------------------------------------------------
// A priority queue ordered by the time a job is due
// ----------------------------------------------------------------------------

/** A binary heap of { at, name } entries ordered by `at`, then by name. */
export class DueQueue {
  constructor() {
    this.items = [];
  }

  /** Returns how many entries are queued. */
  get size() {
    return this.items.length;
  }

  /**
   * Tells whether the entry at index a must come before the entry at index b.
   * @param a - first index
   * @param b - second index
   */
  before(a, b) {
    const x = this.items[a];
    const y = this.items[b];
    return x.at < y.at || (x.at === y.at && x.name < y.name);
  }

  /**
   * Adds an entry.
   * @param entry - { at: number, name: string }
   */
  push(entry) {
    this.items.push(entry);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.before(i, parent)) break;
      [this.items[i], this.items[parent]] = [this.items[parent], this.items[i]];
      i = parent;
    }
  }

  /** Returns the earliest entry without removing it. */
  peek() {
    return this.items[0];
  }

  /** Removes and returns the earliest entry. */
  pop() {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.items.length && this.before(l, smallest)) smallest = l;
        if (r < this.items.length && this.before(r, smallest)) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest], this.items[i]];
        i = smallest;
      }
    }
    return top;
  }
}

// ----------------------------------------------------------------------------
// Jobs: definition, registry and scheduling
// ----------------------------------------------------------------------------

/**
 * Works out when a job runs next after a moment, from its cron or its interval.
 * @param job - a registered job
 * @param from - Date to start after
 */
export function computeNextRun(job, from) {
  if (job.cron) return nextCronRun(job.cron, from);
  return new Date(from.getTime() + job.intervalMs);
}

/**
 * Validates a job definition, registers it and returns the stored job.
 * @param definition - { name, schedule, handler, retry, timeoutMs, tags }
 */
export function defineJob(definition) {
  const { name, schedule, handler } = definition;
  if (!name || typeof name !== "string") throw new SchedulerError("BAD_JOB", "a job needs a name");
  if (typeof handler !== "function") throw new SchedulerError("BAD_JOB", `job ${name} needs a handler function`);
  if (state.jobs.has(name)) throw new SchedulerError("DUPLICATE_JOB", `job ${name} is already defined`);
  const intervalMs = parseInterval(schedule);
  const job = {
    id: state.nextJobId++,
    name,
    schedule,
    cron: intervalMs === null ? parseCron(schedule) : null,
    intervalMs,
    handler,
    retry: normalizeRetryPolicy(definition.retry),
    timeoutMs: definition.timeoutMs ? (typeof definition.timeoutMs === "string" ? parseDuration(definition.timeoutMs) : definition.timeoutMs) : 0,
    tags: [...(definition.tags || [])],
    paused: false,
    runs: 0,
    lastError: null,
    lastRunAt: null,
  };
  job.nextRunAt = computeNextRun(job, now());
  state.jobs.set(name, job);
  emit("job:defined", { name });
  return job;
}

/**
 * Returns a registered job.
 * @param name - the job name
 */
export function getJob(name) {
  const job = state.jobs.get(name);
  if (!job) throw new SchedulerError("UNKNOWN_JOB", `no job named ${name}`);
  return job;
}

/**
 * Lists registered jobs in definition order, optionally only those with a tag.
 * @param tag - optional tag to filter by
 */
export function listJobs(tag) {
  const jobs = [...state.jobs.values()];
  return tag ? jobs.filter((job) => job.tags.includes(tag)) : jobs;
}

/**
 * Removes a job from the registry.
 * @param name - the job name
 */
export function removeJob(name) {
  getJob(name);
  state.jobs.delete(name);
  emit("job:removed", { name });
}

/**
 * Pauses a job so it is skipped until it is resumed.
 * @param name - the job name
 */
export function pauseJob(name) {
  getJob(name).paused = true;
  emit("job:paused", { name });
}

/**
 * Resumes a paused job and schedules its next run from the current time.
 * @param name - the job name
 */
export function resumeJob(name) {
  const job = getJob(name);
  job.paused = false;
  job.nextRunAt = computeNextRun(job, now());
  emit("job:resumed", { name });
}

/**
 * Returns the names of the jobs that are due at a moment, earliest first.
 * @param at - Date to compare with each job's next run
 */
export function dueJobNames(at) {
  const queue = new DueQueue();
  for (const job of state.jobs.values()) {
    if (!job.paused && job.nextRunAt && job.nextRunAt.getTime() <= at.getTime()) queue.push({ at: job.nextRunAt.getTime(), name: job.name });
  }
  const names = [];
  while (queue.size > 0) names.push(queue.pop().name);
  return names;
}

// ----------------------------------------------------------------------------
// Running jobs
// ----------------------------------------------------------------------------

/**
 * Runs a handler once and fails with a timeout error when it takes longer than the limit.
 * @param job - the job
 * @param attempt - attempt number starting at 1
 */
async function runWithTimeout(job, attempt) {
  if (!job.timeoutMs) return job.handler({ name: job.name, attempt, scheduledFor: job.nextRunAt });
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SchedulerError("TIMEOUT", `job ${job.name} timed out after ${formatDuration(job.timeoutMs)}`)), job.timeoutMs);
  });
  try {
    return await Promise.race([job.handler({ name: job.name, attempt, scheduledFor: job.nextRunAt }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs a job with its retry policy, waiting between attempts with the scheduler's sleep.
 * @param job - the job
 */
export async function runJob(job) {
  state.stats.started += 1;
  job.lastRunAt = now();
  emit("job:start", { name: job.name });
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await runWithTimeout(job, attempt);
      job.runs += 1;
      job.lastError = null;
      state.stats.succeeded += 1;
      emit("job:success", { name: job.name, attempt, result });
      return { ok: true, attempts: attempt, result };
    } catch (error) {
      job.lastError = error.message;
      if (error.code === "TIMEOUT") state.stats.timedOut += 1;
      if (!shouldRetry(job.retry, attempt, error)) {
        job.runs += 1;
        state.stats.failed += 1;
        emit("job:failure", { name: job.name, attempt, error: error.message });
        return { ok: false, attempts: attempt, error: error.message };
      }
      state.stats.retried += 1;
      const delay = backoffDelay(job.retry, attempt);
      emit("job:retry", { name: job.name, attempt, delayMs: delay });
      await state.sleep(delay);
    }
  }
}

/**
 * Runs every job that is due at the given moment, in due order, and schedules each one's next run.
 * @param at - Date to treat as the current time; defaults to the scheduler's clock
 */
export async function runDue(at = now()) {
  const results = [];
  for (const name of dueJobNames(at)) {
    const job = state.jobs.get(name);
    const outcome = await runJob(job);
    job.nextRunAt = computeNextRun(job, at);
    results.push({ name, ...outcome });
  }
  return results;
}

/**
 * Runs a job now whether or not it is due, without changing its schedule.
 * @param name - the job name
 */
export async function triggerJob(name) {
  const job = getJob(name);
  return runJob(job);
}

// ----------------------------------------------------------------------------
// Reports
// ----------------------------------------------------------------------------

/**
 * Returns a summary object for a job that is safe to print or serialize.
 * @param job - a registered job
 */
export function summarizeJob(job) {
  return {
    name: job.name,
    schedule: job.schedule,
    paused: job.paused,
    runs: job.runs,
    nextRunAt: job.nextRunAt ? job.nextRunAt.toISOString() : null,
    lastError: job.lastError,
    tags: [...job.tags],
  };
}

/**
 * Formats the registered jobs as an aligned text table.
 * @param tag - optional tag to filter by
 */
export function formatJobTable(tag) {
  const rows = listJobs(tag).map(summarizeJob);
  const headers = ["name", "schedule", "next run", "runs", "state"];
  const body = rows.map((r) => [r.name, r.schedule, r.nextRunAt || "-", String(r.runs), r.paused ? "paused" : r.lastError ? "failing" : "ok"]);
  const widths = headers.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd();
  return [line(headers), line(widths.map((w) => "-".repeat(w))), ...body.map(line)].join("\n");
}

/**
 * Returns the jobs expected to run in a window, as { name, at } entries in time order.
 * @param from - Date the window starts after
 * @param to - Date the window ends at, inclusive
 */
export function forecast(from, to) {
  const entries = [];
  for (const job of state.jobs.values()) {
    if (job.paused) continue;
    let cursor = from;
    for (let guard = 0; guard < 1000; guard += 1) {
      const next = computeNextRun(job, cursor);
      if (!next || next.getTime() > to.getTime()) break;
      entries.push({ name: job.name, at: next });
      cursor = next;
    }
  }
  return entries.sort((a, b) => a.at - b.at || (a.name < b.name ? -1 : 1));
}
