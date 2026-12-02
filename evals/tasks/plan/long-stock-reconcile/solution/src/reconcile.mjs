/**
 * Returns true when the SKU starts with one of the ignored prefixes.
 * @param sku - the SKU text
 * @param prefixes - the ignorePrefixes list of the rules
 */
function ignored(sku, prefixes) {
  return prefixes.some((prefix) => sku.toUpperCase().startsWith(prefix.toUpperCase()));
}

/**
 * Compares the warehouse count of every SKU with the supplier count. SKUs are compared in upper
 * case and the supplier count of a SKU is the sum of its lines.
 * @param warehouse - rows { sku, category, qty }
 * @param supplier - rows { sku, description, qty }
 * @param rules - the parsed config/rules.json
 */
export function reconcile(warehouse, supplier, rules) {
  const theirs = new Map();
  for (const row of supplier) {
    const sku = row.sku.toUpperCase();
    if (!ignored(sku, rules.ignorePrefixes)) theirs.set(sku, (theirs.get(sku) ?? 0) + row.qty);
  }
  const result = { matched: 0, mismatches: [], warehouseOnly: [], supplierOnly: [], byCategory: {} };
  const seen = new Set();
  for (const row of warehouse) {
    const sku = row.sku.toUpperCase();
    if (ignored(sku, rules.ignorePrefixes)) continue;
    seen.add(sku);
    if (!theirs.has(sku)) { result.warehouseOnly.push(sku); continue; }
    const diff = theirs.get(sku) - row.qty;
    const allowed = rules.tolerance[row.category] ?? 0;
    const counts = (result.byCategory[row.category] ??= { matched: 0, mismatched: 0 });
    if (Math.abs(diff) <= allowed) { result.matched += 1; counts.matched += 1; }
    else { result.mismatches.push({ sku, warehouse: row.qty, supplier: theirs.get(sku), diff }); counts.mismatched += 1; }
  }
  for (const sku of theirs.keys()) if (!seen.has(sku)) result.supplierOnly.push(sku);
  result.warehouseOnly.sort();
  result.supplierOnly.sort();
  return result;
}
