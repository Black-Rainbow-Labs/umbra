/**
 * Returns "missing name" when the row has no name, otherwise null.
 * @param row - a parsed row
 */
export function validateName(row) {
  return !row.name || !row.name.trim() ? "missing name" : null;
}
