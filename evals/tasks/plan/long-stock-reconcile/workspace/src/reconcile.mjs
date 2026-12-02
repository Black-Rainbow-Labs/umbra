/**
 * Returns true when the SKU starts with one of the ignored prefixes.
 * @param sku - the SKU text
 * @param prefixes - the ignorePrefixes list of the rules
 */
function ignored(sku, prefixes) {
  return prefixes.some((prefix) => sku.startsWith(prefix));
}

/**
 * Compares the warehouse count of every SKU with the supplier count.
 * @param warehouse - rows { sku, category, qty }
 * @param supplier - rows { sku, description, qty }
 * @param rules - the parsed config/rules.json
 */
export function reconcile(warehouse, supplier, rules) {
  const theirs = new Map();
  for (const row of supplier) {
    if (!ignored(row.sku, rules.ignorePrefixes)) theirs.set(row.sku, row.qty);
  }
  const result = { matched: 0, mismatches: [], warehouseOnly: [], supplierOnly: [] };
  const seen = new Set();
  for (const row of warehouse) {
    if (ignored(row.sku, rules.ignorePrefixes)) continue;
    seen.add(row.sku);
    if (!theirs.has(row.sku)) { result.warehouseOnly.push(row.sku); continue; }
    const diff = theirs.get(row.sku) - row.qty;
    const allowed = rules.tolerance[row.category] ?? 0;
    if (Math.abs(diff) < allowed || diff === 0) result.matched += 1;
    else result.mismatches.push({ sku: row.sku, warehouse: row.qty, supplier: theirs.get(row.sku), diff });
  }
  for (const sku of theirs.keys()) if (!seen.has(sku)) result.supplierOnly.push(sku);
  result.warehouseOnly.sort();
  result.supplierOnly.sort();
  return result;
}
