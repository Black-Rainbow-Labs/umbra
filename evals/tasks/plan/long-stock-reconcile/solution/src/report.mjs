/**
 * Formats the reconciliation result as text, mismatches largest difference first.
 * @param result - the object from reconcile
 * @param asOf - the date text of the report
 */
export function formatReport(result, asOf) {
  const lines = [`Inventory reconciliation as of ${asOf}`, `matched: ${result.matched}`, `mismatches: ${result.mismatches.length}`];
  const ordered = [...result.mismatches].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.sku.localeCompare(b.sku));
  for (const m of ordered) {
    const signed = m.diff > 0 ? `+${m.diff}` : `${m.diff}`;
    lines.push(`  ${m.sku}  warehouse ${m.warehouse}  supplier ${m.supplier}  diff ${signed}`);
  }
  lines.push(`only in warehouse: ${result.warehouseOnly.join(", ") || "none"}`);
  lines.push(`only in supplier: ${result.supplierOnly.join(", ") || "none"}`);
  const categories = Object.keys(result.byCategory || {}).sort();
  if (categories.length) lines.push("by category:", ...categories.map((c) => `  ${c}: ${result.byCategory[c].matched} matched, ${result.byCategory[c].mismatched} mismatched`));
  return lines.join("\n") + "\n";
}
