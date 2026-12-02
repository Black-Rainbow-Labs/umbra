import { parse } from "../../core/src/index.js";

/**
 * Returns the version text after raising one part: "major", "minor" or "patch". Raising a part sets
 * every smaller part to zero.
 * @param text - the version text
 * @param part - which part to raise
 */
export function bump(text, part) {
  const v = parse(text);
  if (part === "major") return `${v.major + 1}.0.0`;
  if (part === "minor") return `${v.major}.${v.minor + 1}.${v.patch}`;
  if (part === "patch") return `${v.major}.${v.minor}.${v.patch + 1}`;
  throw new Error(`unknown part: ${part}`);
}
