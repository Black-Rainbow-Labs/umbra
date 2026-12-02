/**
 * Resolves after the given number of milliseconds.
 * @param ms - how long to wait
 */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
