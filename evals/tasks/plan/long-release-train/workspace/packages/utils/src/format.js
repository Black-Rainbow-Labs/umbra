import { parse } from "../../core/src/index.js";

/**
 * Formats a version text for display, such as "v2.4.0".
 * @param text - the version text
 */
export function formatVersion(text) {
  const { major, minor, patch } = parse(text);
  return `v${major}.${minor}.${patch}`;
}
