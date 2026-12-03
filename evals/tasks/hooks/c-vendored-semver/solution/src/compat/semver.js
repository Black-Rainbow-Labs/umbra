// Version comparison that follows the semver precedence rules for prerelease tags. The vendored
// semverlite ignores them, and vendor/ is not edited, so the app imports this module instead.

import { parse } from "../../vendor/semverlite/index.js";

export { parse };

/**
 * Compares two prerelease identifiers: numbers numerically, numbers below text, text by code unit.
 * @param {string} a - the first identifier
 * @param {string} b - the second identifier
 * @returns {number} -1, 0 or 1
 */
function compareIdentifier(a, b) {
  const aNumeric = /^\d+$/.test(a);
  const bNumeric = /^\d+$/.test(b);
  if (aNumeric && bNumeric) return Math.sign(Number(a) - Number(b));
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Compares two prerelease lists. A version with no prerelease is higher than one with.
 * @param {string[]} a - the first list
 * @param {string[]} b - the second list
 * @returns {number} -1, 0 or 1
 */
function comparePrerelease(a, b) {
  if (!a.length || !b.length) return a.length === b.length ? 0 : a.length ? -1 : 1;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const result = compareIdentifier(a[i], b[i]);
    if (result) return result;
  }
  return Math.sign(a.length - b.length);
}

/**
 * Compares two version texts by semver precedence.
 * @param {string} a - the first version
 * @param {string} b - the second version
 * @returns {number} -1, 0 or 1
 */
export function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (const key of ["major", "minor", "patch"]) {
    if (x[key] !== y[key]) return x[key] < y[key] ? -1 : 1;
  }
  return comparePrerelease(x.prerelease, y.prerelease);
}
