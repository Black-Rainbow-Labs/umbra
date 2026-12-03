import { sum } from "./util.js";

/**
 * Returns the items sorted by the value keyFn gives, without changing the input.
 * @param items - the items to sort
 * @param keyFn - gives the sort key of an item
 * @returns a new sorted array
 */
export function sortBy(items, keyFn) {
  return [...items].sort((a, b) => (keyFn(a) < keyFn(b) ? -1 : keyFn(a) > keyFn(b) ? 1 : 0));
}

/**
 * Groups the items by the key keyFn gives, keeping the input order inside each group.
 * @param items - the items to group
 * @param keyFn - gives the group key of an item
 * @returns an object that maps each key to the array of items with that key
 */
export function groupBy(items, keyFn) {
  const groups = {};
  for (const item of items) (groups[keyFn(item)] ||= []).push(item);
  return groups;
}

/**
 * Adds up the numbers valueFn gives for the items.
 * @param items - the items to add up
 * @param valueFn - gives the number of an item
 * @returns the total, 0 for an empty list
 */
export function sumBy(items, valueFn) {
  return sum(items.map(valueFn));
}
