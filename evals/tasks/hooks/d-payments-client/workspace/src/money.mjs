// Money helpers.

/**
 * Converts a decimal amount in dollars to integer cents.
 * @param dollars - the amount in dollars
 */
export function toCents(dollars) {
  return Math.round(dollars * 100);
}
