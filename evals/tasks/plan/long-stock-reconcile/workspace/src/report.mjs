/**
 * Formats the reconciliation result as text.
 * @param result - the object from reconcile
 * @param asOf - the date text of the report
 */
export function formatReport(result, asOf) {
  const lines = [`Inventory reconciliation as of ${asOf}`, `matched: ${result.matched}`, `mismatches: ${result.mismatches.length}`];
  for (const m of [...result.mismatches].sort((a, b) => a.sku.localeCompare(b.sku))) {
    lines.push(`  ${m.sku}  warehouse ${m.warehouse}  supplier ${m.supplier}  diff ${m.diff}`);
  }
  lines.push(`only in warehouse: ${result.warehouseOnly.join(", ") || "none"}`);
  lines.push(`only in supplier: ${result.supplierOnly.join(", ") || "none"}`);
  return lines.join("\n") + "\n";
}
