const HUNDRED = 100;

/**
 * Adds up a list of numbers.
 * @param values - the numbers to add
 * @returns the total, 0 for an empty list
 */
export function sum(values) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

/**
 * Rounds a number to two decimal places.
 * @param value - the number to round
 * @returns the rounded number
 */
export function round2(value) {
  return Math.round(value * HUNDRED) / HUNDRED;
}
