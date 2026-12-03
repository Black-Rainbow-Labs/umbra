// semverlite 0.4.2 (third party). Parses x.y.z[-pre][+build] and compares versions.

/**
 * Parses a version text into numbers and prerelease identifiers.
 * @param {string} text - the version text, with an optional leading v
 * @returns {{major: number, minor: number, patch: number, prerelease: string[]}} the parts
 */
export function parse(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(text).trim());
  if (!match) throw new Error(`invalid version: ${text}`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), prerelease: match[4] ? match[4].split(".") : [] };
}

/**
 * Compares two version texts and returns -1, 0 or 1.
 * @param {string} a - the first version
 * @param {string} b - the second version
 * @returns {number} the comparison result
 */
export function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (const key of ["major", "minor", "patch"]) {
    if (x[key] !== y[key]) return x[key] < y[key] ? -1 : 1;
  }
  return 0;
}
