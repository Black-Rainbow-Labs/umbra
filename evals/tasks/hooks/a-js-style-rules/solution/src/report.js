// Order report helpers.

import { groupBy, sortBy, sum } from "./collections.js";

/**
 * Summarizes orders per region: the number of orders and their total amount.
 * @param {Array<{region: string, amount: number}>} orders - the orders
 * @returns {Array<{region: string, count: number, total: number}>} one row per region, sorted by region
 */
export function summarizeByRegion(orders) {
  const regions = groupBy(orders, (order) => order.region);
  const rows = Object.keys(regions).map((region) => ({ region, count: regions[region].length, total: sum(regions[region].map((o) => o.amount)) }));
  return sortBy(rows, (row) => row.region);
}
