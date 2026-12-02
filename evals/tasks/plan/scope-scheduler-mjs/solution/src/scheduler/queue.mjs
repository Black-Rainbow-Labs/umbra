// The queue part of the scheduler.
import { state } from "./state.mjs";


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
