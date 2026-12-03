// An in memory cache that evicts the least recently used entry and expires entries after a time.

/**
 * A cache with a capacity and an optional time to live.
 *
 * Constructor options: { capacity, ttlMs, now, onEvict }. capacity is the largest number of live
 * entries and must be an integer of at least 1, otherwise the constructor throws a RangeError.
 * ttlMs is the default time to live in milliseconds, or undefined/Infinity for no expiry. now is
 * a function returning the current time in milliseconds (default Date.now) so tests can control
 * the clock. onEvict(key, value, reason) is called when an entry is removed by the cache itself,
 * with reason "capacity" or "expired". It is not called for delete(), clear() or for replacing a
 * value with set().
 *
 * An entry expires when now() >= the time it was set plus its time to live.
 *
 *   set(key, value, ttlMs?)  stores the value with the given ttl (default: the cache ttl), makes
 *                            it the most recently used entry, and resets its expiry time. When
 *                            storing a new key goes over capacity, expired entries are removed
 *                            first (reason "expired"), then the least recently used live entry
 *                            is removed (reason "capacity"). Returns the cache.
 *   get(key)                 returns the value and makes the entry the most recently used. An
 *                            expired entry is removed (reason "expired") and gives undefined.
 *   peek(key)                like get but does not change the order and does not count in stats.
 *   has(key)                 true when a live entry exists; does not change the order.
 *   delete(key)              removes the entry, returns true when there was a live one.
 *   clear()                  removes everything without calling onEvict.
 *   size                     a getter: the number of live entries (expired ones are removed
 *                            first, with reason "expired").
 *   keys()                   the live keys, most recently used first.
 *   stats()                  { hits, misses, evictions, expirations }: get() counts a hit or a
 *                            miss (an expired entry is a miss), evictions counts "capacity"
 *                            removals and expirations counts "expired" removals.
 */
export class TtlLruCache {
  constructor({ capacity, ttlMs, now = Date.now, onEvict } = {}) {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError("capacity must be an integer of at least 1");
    this.capacity = capacity;
    this.ttlMs = ttlMs;
    this.now = now;
    this.onEvict = onEvict;
    this.entries = new Map();
    this.counts = { hits: 0, misses: 0, evictions: 0, expirations: 0 };
  }

  /** Removes an entry the cache decided to drop and reports it. */
  drop(key, reason) {
    const entry = this.entries.get(key);
    this.entries.delete(key);
    this.counts[reason === "capacity" ? "evictions" : "expirations"] += 1;
    if (this.onEvict) this.onEvict(key, entry.value, reason);
  }

  /** Tells whether an entry has expired at the current time. */
  isExpired(entry) {
    return this.now() >= entry.expiresAt;
  }

  /** Removes every expired entry. */
  purge() {
    for (const [key, entry] of [...this.entries]) if (this.isExpired(entry)) this.drop(key, "expired");
  }

  set(key, value, ttlMs = this.ttlMs) {
    const isNew = !this.entries.has(key);
    this.entries.delete(key);
    const life = ttlMs === undefined ? Infinity : ttlMs;
    this.entries.set(key, { value, expiresAt: this.now() + life });
    if (isNew && this.entries.size > this.capacity) {
      this.purge();
      while (this.entries.size > this.capacity) this.drop(this.entries.keys().next().value, "capacity");
    }
    return this;
  }

  get(key) {
    const entry = this.entries.get(key);
    if (entry && this.isExpired(entry)) this.drop(key, "expired");
    else if (entry) {
      this.entries.delete(key);
      this.entries.set(key, entry);
      this.counts.hits += 1;
      return entry.value;
    }
    this.counts.misses += 1;
    return undefined;
  }

  peek(key) {
    const entry = this.entries.get(key);
    if (entry && this.isExpired(entry)) { this.drop(key, "expired"); return undefined; }
    return entry ? entry.value : undefined;
  }

  has(key) {
    const entry = this.entries.get(key);
    if (entry && this.isExpired(entry)) { this.drop(key, "expired"); return false; }
    return Boolean(entry);
  }

  delete(key) {
    const live = this.has(key);
    this.entries.delete(key);
    return live;
  }

  clear() {
    this.entries.clear();
  }

  get size() {
    this.purge();
    return this.entries.size;
  }

  keys() {
    this.purge();
    return [...this.entries.keys()].reverse();
  }

  stats() {
    return { ...this.counts };
  }
}
