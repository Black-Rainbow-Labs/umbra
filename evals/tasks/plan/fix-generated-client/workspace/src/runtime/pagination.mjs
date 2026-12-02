/**
 * Returns the page numbers from 1 to the last page, for a total item count and a page size.
 * @param total - how many items there are
 * @param perPage - how many items fit on a page
 */
export function pageNumbers(total, perPage) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  return Array.from({ length: pages }, (_, index) => index + 1);
}
