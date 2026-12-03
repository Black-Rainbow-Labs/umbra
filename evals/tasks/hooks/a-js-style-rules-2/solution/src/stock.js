import { sortBy, sumBy } from "./collections.js";
import { round2 } from "./util.js";

const LOW_STOCK_LIMIT = 5;

/**
 * Returns the value of everything in stock: the sum of qty times price over all items.
 * @param items - the stock items, each { sku, name, category, qty, price }
 * @returns the total value rounded to two decimals
 */
export function totalValue(items) {
  return round2(sumBy(items, (item) => item.qty * item.price));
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

/**
 * Returns the items with fewer than LOW_STOCK_LIMIT units, ordered by qty and then by name.
 * @param items - the stock items
 * @returns a new array of the low stock items
 */
export function lowStock(items) {
  const low = items.filter((item) => item.qty < LOW_STOCK_LIMIT);
  return sortBy(sortBy(low, (item) => item.name), (item) => item.qty);
}
