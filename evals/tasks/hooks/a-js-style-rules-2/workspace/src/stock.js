import { sortBy } from "./collections.js";
import { round2, sum } from "./util.js";

/**
 * Returns the value of everything in stock: the sum of qty times price over all items.
 * @param items - the stock items, each { sku, name, category, qty, price }
 * @returns the total value rounded to two decimals
 */
export function totalValue(items) {
  return round2(sum(items.map((item) => item.qty * item.price)));
}

/**
 * Finds the item with a sku.
 * @param items - the stock items
 * @param sku - the sku to look for
 * @returns the item, or undefined when there is none
 */
export function findItem(items, sku) {
  return items.find((item) => item.sku === sku);
}

/**
 * Returns a new list where the item with the sku has amount more units. Throws when the sku is unknown.
 * @param items - the stock items
 * @param sku - the sku to restock
 * @param amount - how many units arrived
 * @returns a new array, the input is not changed
 */
export function restock(items, sku, amount) {
  if (!findItem(items, sku)) throw new Error(`unknown sku: ${sku}`);
  return items.map((item) => (item.sku === sku ? { ...item, qty: item.qty + amount } : item));
}

/**
 * Lists the items ordered by sku.
 * @param items - the stock items
 * @returns a new array sorted by sku
 */
export function listBySku(items) {
  return sortBy(items, (item) => item.sku);
}
