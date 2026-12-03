import { roundCents } from "./money.js";

/**
 * Returns the tax on an amount.
 * @param {number} amountCents - the taxable amount in cents
 * @param {number} ratePercent - the tax rate in percent, such as 8 for 8%
 * @returns {number} the tax in whole cents
 */
export function taxFor(amountCents, ratePercent) {
  return roundCents((amountCents * ratePercent) / 100);
}
