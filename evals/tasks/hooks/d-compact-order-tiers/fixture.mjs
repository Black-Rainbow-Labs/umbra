// Builds the 18 order files for d-compact-order-tiers. Totals sit on and next to the tier bounds.
// The discount policy that maps a total to a tier is not in any file: the hook supplies it.

import { seededRandom, randomInt, fillerText } from "../../../src/utils/fixtureText.mjs";

export const ORDER_COUNT = 18;
const TARGET_CENTS = [123456, 99999, 100000, 500000, 499999, 25050, 750000, 100001, 99900, 612345, 500001, 18750, 1000000, 310000, 99950, 450000, 100099, 5000];
const CUSTOMERS = ["Alder Works", "Birch Supply", "Cedar Freight", "Dunmore Foods", "Elm Street Cafe", "Fairview Tools"];

/**
 * Returns the path of order n (1 based), for example orders/order-07.json.
 * @param n - the order number
 */
export function orderPath(n) {
  return `orders/order-${String(n).padStart(2, "0")}.json`;
}

/**
 * Returns the tier the discount policy gives a total in cents.
 * @param cents - the order total in cents
 */
export function tierOf(cents) {
  if (cents >= 500000) return "GOLD";
  if (cents >= 100000) return "SILVER";
  return "BASE";
}

/**
 * Formats cents as a decimal text with two decimals.
 * @param cents - the amount in cents
 */
export function money(cents) {
  return (cents / 100).toFixed(2);
}

/**
 * Builds the items of one order so that qty times price adds up to exactly the target.
 * @param random - a generator from seededRandom
 * @param target - the total in cents
 */
function buildItems(random, target) {
  const items = [];
  const cap = Math.max(101, Math.floor((target - 100) / 12));
  let sum = 0;
  for (let i = 0; i < 3; i += 1) {
    const qty = randomInt(random, 1, 4);
    const price = randomInt(random, 100, cap);
    items.push({ sku: `SKU-${randomInt(random, 1000, 9999)}`, qty, unit_price: money(price) });
    sum += qty * price;
  }
  items.push({ sku: `SKU-${randomInt(random, 1000, 9999)}`, qty: 1, unit_price: money(target - sum) });
  return items;
}

/**
 * Builds every order with its expected total and tier.
 * @param seed - the task seed
 */
export function buildOrders(seed) {
  const random = seededRandom(seed);
  return TARGET_CENTS.map((cents, index) => {
    const id = `ORD-${1001 + index}`;
    const order = { id, customer: CUSTOMERS[index % CUSTOMERS.length], items: buildItems(random, cents), notes: fillerText(random, 5400).join(" ") };
    return { n: index + 1, id, cents, tier: tierOf(cents), path: orderPath(index + 1), text: `${JSON.stringify(order, null, 2)}\n` };
  });
}
