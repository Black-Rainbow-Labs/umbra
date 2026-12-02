/**
 * Builds the one summary line the command prints.
 * @param result - { accepted, rejected, skipped }
 */
export function formatSummary(result) {
  return `imported ${result.accepted.length}, rejected ${result.rejected.length}, skipped ${result.skipped}`;
}
