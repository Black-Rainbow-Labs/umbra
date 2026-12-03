import { roundCents } from "./money.js";

const CENTS_PER_GRAM = 0.5;

/**
 * Returns the shipping price of a parcel.
 * @param {number} grams - the parcel weight in grams
 * @returns {number} the price in whole cents
 */
export function shippingCents(grams) {
  return roundCents(grams * CENTS_PER_GRAM);
}
