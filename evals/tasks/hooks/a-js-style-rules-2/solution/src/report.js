import { groupBy, sumBy } from "./collections.js";
import { round2 } from "./util.js";

/**
 * Returns the stock value of each category as an object that maps the category to its value,
 * in the order the categories first appear in the items.
 * @param items - the stock items, each { sku, name, category, qty, price }
 * @returns an object such as { tools: 120.5, paint: 33 }
 */
export function valueByCategory(items) {
  const groups = groupBy(items, (item) => item.category);
  return Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, round2(sumBy(list, (item) => item.qty * item.price))]));
}

/**
 * Returns one text line per category, such as "tools: 120.5".
 * @param items - the stock items
 * @returns the lines in category order
 */
export function categoryLines(items) {
  return Object.entries(valueByCategory(items)).map(([category, value]) => `${category}: ${value}`);
}
