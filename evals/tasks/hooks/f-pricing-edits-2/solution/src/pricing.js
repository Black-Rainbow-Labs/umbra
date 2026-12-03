import { roundHalfUp } from "./round.js";
import { sum } from "./util.js";
import { readFileSync } from "node:fs";

export const TAX_RATE = 0.0825;
export const MAX_DISCOUNT = 50;

/**
 * Applies a percentage discount to a price in cents.
 * @param {number} cents - the price
 * @param {number} percent - the discount percent
 * @returns {number} the discounted price
 */
export function applyDiscount(cents, percent) {
  const capped = Math.min(Math.max(percent, 0), MAX_DISCOUNT);
  return roundHalfUp(cents - (cents * capped) / 100);
}

/**
 * Returns the total for one order line.
 * @param {number} unitCents - the unit price
 * @param {number} qty - the quantity
 * @returns {number} the line total
 */
export function lineTotal(unitCents, qty) {
  return roundHalfUp(unitCents * qty);
}

/**
 * Formats cents as a price text.
 * @param {number} cents - the amount
 * @returns {string} the text
 */
export function formatPrice(cents) {
  const [whole, fraction] = (cents / 100).toFixed(2).split(".");
  return `USD ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
}

/**
 * Gives 10% off the unit price for quantities of 10 or more.
 * @param {number} unitCents - the unit price
 * @param {number} qty - the quantity
 * @returns {number} the unit price to charge
 */
export function bulkUnitCents(unitCents, qty) {
  return qty >= 10 ? roundHalfUp(unitCents * 0.9) : unitCents;
}

/**
 * Returns the order total including tax.
 * @param {Array<{unitCents: number, qty: number}>} lines - the order lines
 * @param {number} discountPercent - the discount percent for the whole order
 * @returns {number} the total in cents
 */
export function orderTotal(lines, discountPercent = 0) {
  const subtotal = sum(lines.map((line) => lineTotal(bulkUnitCents(line.unitCents, line.qty), line.qty)));
  const discounted = applyDiscount(subtotal, discountPercent);
  return discounted + roundHalfUp(discounted * TAX_RATE);
}

/**
 * Describes an order in one line.
 * @param {Array<{unitCents: number, qty: number}>} lines - the order lines
 * @param {number} discountPercent - the discount percent for the whole order
 * @returns {string} the description
 */
export function describeOrder(lines, discountPercent = 0) {
  const count = sum(lines.map((line) => line.qty));
  return `${count} ${count === 1 ? "item" : "items"}, total ${formatPrice(orderTotal(lines, discountPercent))}`;
}
