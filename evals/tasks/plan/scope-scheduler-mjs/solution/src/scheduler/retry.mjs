// The retry part of the scheduler.
import { SchedulerError, getJob, state } from "./state.mjs";
import { formatDuration, parseDuration } from "./timeparse.mjs";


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
