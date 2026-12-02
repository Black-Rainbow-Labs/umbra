/**
 * Splits CSV text into an array of objects keyed by the header line.
 * @param text - the whole file text
 */
export function parseCsv(text) {
  const lines = text.split("\n").filter((line) => line.length > 0);
  const header = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(header.map((name, i) => [name, cells[i]]));
  });
}

/**
 * Turns a parsed warehouse row into { sku, category, qty }.
 * @param row - an object from parseCsv
 */
export function warehouseRow(row) {
  return { sku: row.sku, category: row.category, qty: Number(row.qty) };
}

/**
 * Turns a parsed supplier row into { sku, description, qty }.
 * @param row - an object from parseCsv
 */
export function supplierRow(row) {
  return { sku: row.sku, description: row.description, qty: Number(row.qty) };
}
