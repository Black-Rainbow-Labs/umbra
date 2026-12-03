// Small array helpers used by the reports.

/**
 * Sums a list of numbers.
 * @param {number[]} values - the numbers to add
 * @returns {number} the total, 0 for an empty list
 */
export function sum(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/**
 * Returns the items sorted by the value keyFn gives, without changing the input.
 * @param {Array<object>} items - the items to sort
 * @param {(item: object) => string|number} keyFn - gives the sort key of an item
 * @returns {Array<object>} a new sorted array
 */
export function sortBy(items, keyFn) {
  return [...items].sort((a, b) => (keyFn(a) < keyFn(b) ? -1 : keyFn(a) > keyFn(b) ? 1 : 0));
}

/**
 * Groups items by the key keyFn gives, keeping the input order inside each group.
 * @param {Array<object>} items - the items to group
 * @param {(item: object) => string} keyFn - gives the group key of an item
 * @returns {Object<string, Array<object>>} an object mapping each key to its items
 */
export function groupBy(items, keyFn) {
  const groups = {};
  for (const item of items) {
    const key = keyFn(item);
    if (!Object.hasOwn(groups, key)) groups[key] = [];
    groups[key].push(item);
  }
  return groups;
}

/**
 * Splits an array into arrays of at most size items.
 * @param {Array<any>} items - the array to split
 * @param {number} size - the largest chunk length, at least 1
 * @returns {Array<Array<any>>} the chunks in order
 */
export function chunk(items, size) {
  if (!(size >= 1)) throw new RangeError("size must be at least 1");
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/**
 * Keeps the first item for each key keyFn gives.
 * @param {Array<object>} items - the items
 * @param {(item: object) => string|number} keyFn - gives the identity key of an item
 * @returns {Array<object>} the items without later duplicates
 */
export function uniqueBy(items, keyFn) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
