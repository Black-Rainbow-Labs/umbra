/**
 * Returns the items sorted by the value keyFn gives, without changing the input.
 * @param items - the items to sort
 * @param keyFn - gives the sort key of an item
 * @returns a new sorted array
 */
export function sortBy(items, keyFn) {
  return [...items].sort((a, b) => (keyFn(a) < keyFn(b) ? -1 : keyFn(a) > keyFn(b) ? 1 : 0));
}
