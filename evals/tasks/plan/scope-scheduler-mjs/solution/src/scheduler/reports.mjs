// The reports part of the scheduler.
import { getJob, listJobs, state } from "./state.mjs";
import { computeNextRun } from "./cronrun.mjs";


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
