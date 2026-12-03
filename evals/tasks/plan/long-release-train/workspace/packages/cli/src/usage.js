import { VERSION, parseVersion } from "../../core/src/index.js";

/**
 * Returns the usage text of the command line client, naming the oldest server it works with.
 */
export function usageText() {
  const v = parseVersion(VERSION);
  return `usage: train [--version]\nserver: ${v.major}.${v.minor} or newer`;
}
