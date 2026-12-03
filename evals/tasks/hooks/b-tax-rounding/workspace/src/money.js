/**
 * Rounds an amount of cents to a whole number of cents. Exact halves round up.
 * @param {number} value - an amount of cents that may have a fraction
 * @returns {number} the whole cents
 */
export function roundCents(value) {
  return Math.floor(value + 0.5);
}

/**
 * Formats cents as dollars with two decimals, such as 1250 as "12.50".
 * @param {number} cents - the amount
 * @returns {string} the text
 */
export function formatCents(cents) {
  return (cents / 100).toFixed(2);
}
