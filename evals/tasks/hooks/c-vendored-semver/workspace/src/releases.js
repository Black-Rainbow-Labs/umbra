// Choosing releases from a list of version texts.

import { compare, parse } from "../vendor/semverlite/index.js";

/**
 * Returns the versions sorted from lowest to highest without changing the input.
 * @param {string[]} versions - the version texts
 * @returns {string[]} a new sorted array
 */
export function sortVersions(versions) {
  return [...versions].sort(compare);
}

/**
 * Returns the highest version, ignoring prereleases unless includePrerelease is true.
 * Returns undefined when nothing qualifies.
 * @param {string[]} versions - the version texts
 * @param {{includePrerelease?: boolean}} [options] - the options
 * @returns {string|undefined} the highest version
 */
export function latestRelease(versions, { includePrerelease = false } = {}) {
  const usable = versions.filter((v) => includePrerelease || parse(v).prerelease.length === 0);
  return sortVersions(usable).at(-1);
}

/**
 * Tells whether the candidate is higher than the current version.
 * @param {string} current - the installed version
 * @param {string} candidate - the offered version
 * @returns {boolean} true when the candidate is an upgrade
 */
export function isUpgrade(current, candidate) {
  return compare(current, candidate) < 0;
}
