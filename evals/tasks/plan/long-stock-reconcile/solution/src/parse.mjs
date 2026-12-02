/**
 * Splits CSV text into rows of cells. Handles a leading byte order mark, CRLF line endings and
 * quoted cells that contain commas, line breaks or doubled quotes.
 * @param text - the whole file text
 */
function splitRows(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const body = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Splits CSV text into an array of objects keyed by the header line.
 * @param text - the whole file text
 */
export function parseCsv(text) {
  const [header, ...rows] = splitRows(text);
  return rows.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i]])));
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
