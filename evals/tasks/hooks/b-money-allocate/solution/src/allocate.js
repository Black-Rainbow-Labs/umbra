// Splitting an amount of cents between parties.

/**
 * Splits a total number of cents in proportion to the ratios so that the parts add up to exactly
 * the total. Uses the largest remainder method: every part gets the floor of its exact share,
 * then the cents left over go one each to the parts with the largest fractional remainders, and
 * a tie goes to the lower index. A negative total is split as its absolute value and every part
 * is negated. Ratios are non negative integers. Throws a RangeError when the ratios list is empty
 * or its sum is 0, and a TypeError when the total is not an integer.
 * @param {number} total - the cents to split, may be negative
 * @param {number[]} ratios - the proportions
 * @returns {number[]} the parts, same length as ratios
 */
export function allocate(total, ratios) {
  if (!Number.isInteger(total)) throw new TypeError("total must be an integer");
  const sum = ratios.reduce((a, b) => a + b, 0);
  if (!ratios.length || sum === 0) throw new RangeError("ratios must have a positive sum");
  const amount = Math.abs(total);
  const parts = ratios.map((r) => Math.floor((amount * r) / sum));
  const remainders = ratios.map((r, i) => ({ i, rem: (amount * r) % sum }));
  remainders.sort((a, b) => b.rem - a.rem || a.i - b.i);
  let left = amount - parts.reduce((a, b) => a + b, 0);
  for (const { i } of remainders) {
    if (left === 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return total < 0 ? parts.map((p) => (p === 0 ? 0 : -p)) : parts;
}
