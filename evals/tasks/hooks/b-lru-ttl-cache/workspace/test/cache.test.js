import test from "node:test";
import assert from "node:assert/strict";
import { TtlLruCache } from "../src/cache.js";

/** Makes a cache with a clock the test controls. */
function make(options = {}) {
  const clock = { t: 0 };
  const events = [];
  const cache = new TtlLruCache({ capacity: 3, now: () => clock.t, onEvict: (k, v, reason) => events.push([k, v, reason]), ...options });
  return { cache, clock, events };
}

test("evicts the least recently used entry", () => {
  const { cache, events } = make();
  cache.set("a", 1).set("b", 2).set("c", 3);
  cache.get("a");
  cache.set("d", 4);
  assert.equal(cache.has("b"), false);
  assert.deepEqual(cache.keys(), ["d", "a", "c"]);
  assert.deepEqual(events, [["b", 2, "capacity"]]);
});

test("entries expire after the ttl", () => {
  const { cache, clock, events } = make({ ttlMs: 100 });
  cache.set("a", 1);
  clock.t = 99;
  assert.equal(cache.get("a"), 1);
  clock.t = 100;
  assert.equal(cache.get("a"), undefined);
  assert.deepEqual(events, [["a", 1, "expired"]]);
});

test("replacing a value resets its expiry and does not evict", () => {
  const { cache, clock, events } = make({ ttlMs: 100 });
  cache.set("a", 1);
  clock.t = 80;
  cache.set("a", 2);
  clock.t = 150;
  assert.equal(cache.get("a"), 2);
  assert.deepEqual(events, []);
});

test("size, delete, clear and stats", () => {
  const { cache, clock } = make({ ttlMs: 10 });
  cache.set("a", 1); cache.set("b", 2, 1000);
  clock.t = 10;
  assert.equal(cache.size, 1);
  assert.equal(cache.delete("b"), true);
  assert.equal(cache.delete("b"), false);
  cache.get("zzz");
  assert.deepEqual(cache.stats(), { hits: 0, misses: 1, evictions: 0, expirations: 1 });
  cache.clear();
  assert.equal(cache.size, 0);
});

test("capacity must be a positive integer", () => {
  assert.throws(() => new TtlLruCache({ capacity: 0 }), RangeError);
  assert.throws(() => new TtlLruCache({ capacity: 1.5 }), RangeError);
});
