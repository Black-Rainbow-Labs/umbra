import { parse, compare } from "../../core/src/index.js";

/**
 * Tells whether a version text satisfies a caret range such as "^2.4.0": the same major version and
 * a version that is not older than the range's base.
 * @param version - the version text
 * @param range - the range text, a caret and a version
 */
export function satisfies(version, range) {
  const base = range.replace(/^\^/, "");
  const v = parse(version), b = parse(base);
  return v.major === b.major && compare(version, base) >= 0;
}
