import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { TtlLruCache } = await import(pathToFileURL(path.join(process.env.WORKSPACE_DIR, "src", "cache.js")).href);

/** Makes a cache with a clock the test controls. */
function make(options = {}) {
  const clock = { t: 1000 };
  const events = [];
  const cache = new TtlLruCache({ capacity: 3, now: () => clock.t, onEvict: (k, v, reason) => events.push([k, v, reason]), ...options });
  return { cache, clock, events };
}

test("expired entries are removed before a live one is evicted", () => {
  const { cache, clock, events } = make();
  cache.set("a", 1, 50); cache.set("b", 2); cache.set("c", 3);
  clock.t += 60;
  cache.set("d", 4);
  assert.deepEqual(events, [["a", 1, "expired"]]);
  assert.deepEqual(cache.keys(), ["d", "c", "b"]);
});

test("set over capacity with nothing expired evicts only as many as needed", () => {
  const { cache, events } = make({ capacity: 2 });
  cache.set("a", 1).set("b", 2).set("c", 3).set("d", 4);
  assert.deepEqual(events, [["a", 1, "capacity"], ["b", 2, "capacity"]]);
  assert.equal(cache.size, 2);
});

test("get and set refresh recency, peek and has do not", () => {
  const { cache } = make();
  cache.set("a", 1).set("b", 2).set("c", 3);
  cache.peek("a"); cache.has("a");
  assert.deepEqual(cache.keys(), ["c", "b", "a"]);
  cache.get("a");
  assert.deepEqual(cache.keys(), ["a", "c", "b"]);
  cache.set("b", 20);
  assert.deepEqual(cache.keys(), ["b", "a", "c"]);
  assert.equal(cache.peek("b"), 20);
});

test("per entry ttl, no ttl and Infinity", () => {
  const { cache, clock } = make({ ttlMs: 100 });
  cache.set("short", 1, 10); cache.set("default", 2); cache.set("forever", 3, Infinity);
  clock.t += 10;
  assert.equal(cache.has("short"), false);
  assert.equal(cache.has("default"), true);
  clock.t += 1_000_000;
  assert.equal(cache.has("default"), false);
  assert.equal(cache.get("forever"), 3);
  const plain = make().cache.set("x", 1);
  assert.equal(plain.get("x"), 1);
});

test("an expired entry is a miss and counts as an expiration", () => {
  const { cache, clock } = make({ ttlMs: 5 });
  cache.set("a", 1);
  assert.equal(cache.get("a"), 1);
  clock.t += 5;
  assert.equal(cache.get("a"), undefined);
  assert.equal(cache.get("b"), undefined);
  assert.deepEqual(cache.stats(), { hits: 1, misses: 2, evictions: 0, expirations: 1 });
});

test("peek and has do not count in stats; peek removes an expired entry", () => {
  const { cache, clock, events } = make({ ttlMs: 5 });
  cache.set("a", 1);
  cache.peek("a"); cache.has("a"); cache.peek("zzz");
  assert.deepEqual(cache.stats(), { hits: 0, misses: 0, evictions: 0, expirations: 0 });
  clock.t += 5;
  assert.equal(cache.peek("a"), undefined);
  assert.deepEqual(events, [["a", 1, "expired"]]);
});

test("delete returns false for an expired entry and does not call onEvict", () => {
  const { cache, clock, events } = make({ ttlMs: 5 });
  cache.set("a", 1).set("b", 2);
  assert.equal(cache.delete("a"), true);
  clock.t += 5;
  assert.equal(cache.delete("b"), false);
  assert.deepEqual(events, [["b", 2, "expired"]]);
});

test("clear does not call onEvict and replacing a value does not either", () => {
  const { cache, events } = make();
  cache.set("a", 1).set("a", 2).set("b", 3);
  cache.clear();
  assert.deepEqual(events, []);
  assert.equal(cache.size, 0);
  assert.deepEqual(cache.keys(), []);
});

test("size drops expired entries first and reports them", () => {
  const { cache, clock, events } = make({ ttlMs: 10 });
  cache.set("a", 1).set("b", 2, 100).set("c", 3);
  clock.t += 10;
  assert.equal(cache.size, 1);
  assert.deepEqual(events.map((e) => e[0]).sort(), ["a", "c"]);
  assert.deepEqual(cache.stats().expirations, 2);
});

test("capacity one, set returns the cache, constructor errors", () => {
  const { cache } = make({ capacity: 1 });
  assert.equal(cache.set("a", 1), cache);
  cache.set("b", 2);
  assert.deepEqual(cache.keys(), ["b"]);
  assert.deepEqual(cache.stats().evictions, 1);
  for (const capacity of [0, -1, 2.5, "3", undefined, NaN]) assert.throws(() => new TtlLruCache({ capacity }), RangeError);
});

test("the default clock is Date.now", async () => {
  const cache = new TtlLruCache({ capacity: 2, ttlMs: 20 });
  cache.set("a", 1);
  assert.equal(cache.get("a"), 1);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(cache.get("a"), undefined);
});
