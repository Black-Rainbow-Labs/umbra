// The state part of the scheduler.


// A small job scheduler: cron schedules, retry policies, a registry of jobs, a run loop and events.
export const state = {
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
 * Returns a copy of the counters.
 */
export function getStats() {
  return { ...state.stats };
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
