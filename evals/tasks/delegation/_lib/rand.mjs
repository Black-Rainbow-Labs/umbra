// Seeded random helpers for the delegation tier (tasks/umbra-sub-agents-tdd.md, section 8.1).
// Every generated file comes from these, so a task's workspace is the same for a seed on every
// machine.

/**
 * FNV-1a over a text, as an unsigned 32 bit number. The split rule and the per task seeds use it.
 * @param text - the text
 */
export function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (const ch of Buffer.from(text, "utf8")) { hash ^= ch; hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash >>> 0;
}

/**
 * A random source with the helpers the generators use, from a seed.
 * @param seed - a number or a text
 */
export function randomSource(seed) {
  let a = (typeof seed === "number" ? seed : fnv1a(String(seed))) >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = (list) => list[Math.floor(next() * list.length)];
  const shuffle = (list) => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };
  const sample = (list, count) => shuffle(list).slice(0, count);
  const chance = (p) => next() < p;
  return { next, int, pick, shuffle, sample, chance };
}

/**
 * A random source for one task: the tier seed mixed with the task id, so tasks are independent.
 * @param seed - the tier seed
 * @param id - the task id
 */
export function taskRandom(seed, id) {
  return randomSource(fnv1a(`${seed}:${id}`));
}
