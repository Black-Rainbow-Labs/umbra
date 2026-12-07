// Version requirement checks.

import { compare } from "./compat/semver.js";

/**
 * Tells whether a version is at least the minimum version.
 * @param {string} version - the version to test
 * @param {string} minimum - the lowest acceptable version
 * @returns {boolean} true when version >= minimum
 */
export function meetsMinimum(version, minimum) {
  return compare(version, minimum) >= 0;
}
