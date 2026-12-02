// The jobs part of the scheduler.
import { SchedulerError, getJob, now, state } from "./state.mjs";
import { emit } from "./events.mjs";
import { parseCron, parseDuration, parseInterval } from "./timeparse.mjs";
import { normalizeRetryPolicy } from "./retry.mjs";
import { computeNextRun } from "./cronrun.mjs";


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
