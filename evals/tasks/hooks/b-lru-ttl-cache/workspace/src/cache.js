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
 *                            Like get, it removes an expired entry (reason "expired") and gives
 *                            undefined.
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
  constructor(options) {
    throw new Error("not implemented");
  }
}
