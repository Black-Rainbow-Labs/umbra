/**
 * Parses "MAJOR.MINOR.PATCH" into numbers.
 * @param text - the version text
 */
export function parse(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (!match) throw new Error(`invalid version: ${text}`);
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

/**
 * Compares two version texts, returning a negative, zero or positive number.
 * @param a - first version text
 * @param b - second version text
 */
export function compare(a, b) {
  const x = parse(a), y = parse(b);
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch;
}

/**
 * Parses a version text. Kept for old callers.
 * @deprecated use parse
 * @param text - the version text
 */
export function parseVersion(text) {
  return parse(text);
}
