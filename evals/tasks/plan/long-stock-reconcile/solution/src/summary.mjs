/**
 * Returns the short summary used in the export, such as "1 mismatch" or "3 mismatches".
 * @param count - the number of mismatches
 */
export function summaryLine(count) {
  return count === 1 ? "1 mismatch" : `${count} mismatches`;
}
