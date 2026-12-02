// The runner part of the scheduler.
import { SchedulerError, now, state } from "./state.mjs";
import { emit } from "./events.mjs";
import { formatDuration } from "./timeparse.mjs";
import { backoffDelay, shouldRetry } from "./retry.mjs";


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
