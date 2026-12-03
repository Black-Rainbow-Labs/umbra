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
