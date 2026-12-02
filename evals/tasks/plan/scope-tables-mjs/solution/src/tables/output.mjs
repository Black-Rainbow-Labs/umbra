// The output part of the table store.
import { state } from "./state.mjs";
import { getTable, rowCount } from "./tables.mjs";


/** Returns one { name, rows, indexes } entry per table, in creation order. */
export function tableSummary() {
  return [...state.tables.keys()].map((name) => ({ name, rows: rowCount(name), indexes: [...getTable(name).indexes.keys()] }));
}


/**
 * Turns one cell into text; dates print as YYYY-MM-DD, null as an empty string.
 * @param value - a cell value
 */
function cellText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}


/**
 * Renders rows as an aligned text table with a header and a rule.
 * @param rows - list of row objects with the same keys
 */
export function formatTable(rows) {
  if (rows.length === 0) return "(no rows)";
  const headers = Object.keys(rows[0]);
  const body = rows.map((row) => headers.map((h) => cellText(row[h])));
  const widths = headers.map((h, i) => Math.max(h.length, ...body.map((r) => r[i].length)));
  const line = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join(" | ").trimEnd();
  return [line(headers), widths.map((w) => "-".repeat(w)).join("-+-"), ...body.map(line)].join("\n");
}


/**
 * Quotes a CSV field when it holds a comma, quote or line break.
 * @param text - the field text
 */
function csvField(text) {
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}


/**
 * Renders rows as CSV with a header line and `\n` line endings.
 * @param rows - list of row objects with the same keys
 */
export function toCsv(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  return [headers.map(csvField).join(","), ...rows.map((row) => headers.map((h) => csvField(cellText(row[h]))).join(","))].join("\n") + "\n";
}


/**
 * Renders rows as a JSON array, one row per line.
 * @param rows - list of row objects
 */
export function toJson(rows) {
  if (rows.length === 0) return "[]";
  return "[\n" + rows.map((row) => "  " + JSON.stringify(row, function (key, value) { return this[key] instanceof Date ? this[key].toISOString().slice(0, 10) : value; })).join(",\n") + "\n]";
}


/**
 * Renders rows as a Markdown table.
 * @param rows - list of row objects with the same keys
 */
export function toMarkdown(rows) {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const escape = (text) => text.replace(/\|/g, "\\|");
  return [`| ${headers.join(" | ")} |`, `| ${headers.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${headers.map((h) => escape(cellText(row[h]))).join(" | ")} |`)].join("\n");
}


/**
 * Describes a table's columns as text, one line per column.
 * @param tableName - table name
 */
export function describeTable(tableName) {
  const table = getTable(tableName);
  const lines = [`${table.name} (${table.rows.length} rows)`];
  for (const c of table.columns) {
    const flags = [c.required ? "required" : "", c.unique ? "unique" : "", table.indexes.has(c.name) ? "indexed" : ""].filter(Boolean);
    lines.push(`  ${c.name}: ${c.type}${flags.length ? ` (${flags.join(", ")})` : ""}`);
  }
  return lines.join("\n");
}
