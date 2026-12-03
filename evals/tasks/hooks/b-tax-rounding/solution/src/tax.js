import { roundHalfEven } from "./money.js";

/**
 * Returns the tax on an amount. Exact halves of a cent round to the even cent.
 * @param {number} amountCents - the taxable amount in cents
 * @param {number} ratePercent - the tax rate in percent, such as 8 for 8%
 * @returns {number} the tax in whole cents
 */
export function taxFor(amountCents, ratePercent) {
  return roundHalfEven((amountCents * ratePercent) / 100);
}

/**
 * Returns the tax on order lines: the tax of each line (cents times qty) is rounded on its own and
 * the results are added up.
 * @param {Array<{cents: number, qty: number}>} lines - the order lines
 * @param {number} ratePercent - the tax rate in percent
 * @returns {number} the tax in whole cents
 */
export function taxForLines(lines, ratePercent) {
  return lines.reduce((total, line) => total + taxFor(line.cents * line.qty, ratePercent), 0);
}
