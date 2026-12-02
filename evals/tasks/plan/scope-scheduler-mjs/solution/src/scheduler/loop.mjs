// The loop part of the scheduler.
import { getJob, now, state } from "./state.mjs";
import { computeNextRun } from "./cronrun.mjs";
import { dueJobNames } from "./queue.mjs";
import { runJob } from "./runner.mjs";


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
