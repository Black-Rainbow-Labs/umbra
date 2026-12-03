// Splitting an amount of cents between parties.

/**
 * Splits a total number of cents in proportion to the ratios so that the parts add up to exactly
 * the total. Uses the largest remainder method: every part gets the floor of its exact share,
 * then the cents left over go one each to the parts with the largest fractional remainders, and
 * a tie goes to the lower index. A negative total is split as its absolute value and every part
 * is negated. A part is never -0. Parts stay exact for any safe integer total. Ratios are non negative integers. Throws a RangeError when the ratios list is empty
 * or its sum is 0, and a TypeError when the total is not an integer.
 * @param {number} total - the cents to split, may be negative
 * @param {number[]} ratios - the proportions
 * @returns {number[]} the parts, same length as ratios
 */
export function allocate(total, ratios) {
  throw new Error("not implemented");
}
