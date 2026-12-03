import { roundCents } from "./money.js";

/**
 * Takes a percentage off a price.
 * @param {number} cents - the price in cents
 * @param {number} percent - the discount in percent
 * @returns {number} the discounted price in whole cents
 */
export function applyPercentOff(cents, percent) {
  return roundCents(cents - (cents * percent) / 100);
}
