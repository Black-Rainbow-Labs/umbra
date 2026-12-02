// The rows part of the table store.
import { TableError, state } from "./state.mjs";
import { coerceValue, formatValue } from "./types.mjs";
import { getTable } from "./tables.mjs";
import { addToIndex, matchingRows, rebuildIndexes } from "./matching.mjs";


/**
 * Builds a stored row from raw input: defaults, coercion, required and unique checks.
 * @param table - the table
 * @param raw - an object of raw column values
 */
function buildRow(table, raw) {
  const row = { id: table.nextId };
  for (const column of table.columns) {
    const given = raw[column.name];
    const value = coerceValue(column.type, given === undefined ? column.default : given, column.name);
    if (value === null && column.required) throw new TableError("MISSING_VALUE", `${column.name} is required`);
    if (value !== null && column.unique && table.rows.some((r) => sameValue(r[column.name], value))) throw new TableError("DUPLICATE", `${column.name} must be unique: ${formatValue(column.type, value)}`);
    row[column.name] = value;
  }
  const unknown = Object.keys(raw).filter((key) => !table.columns.some((c) => c.name === key));
  if (unknown.length) throw new TableError("UNKNOWN_COLUMN", `unknown column ${unknown[0]}`);
  return row;
}


/**
 * Compares two stored values for equality, dates by time.
 * @param a - first value
 * @param b - second value
 */
function sameValue(a, b) {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === "object" && a !== null) return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}


/**
 * Adds one row to a table and returns the stored row.
 * @param tableName - table name
 * @param raw - an object of raw column values
 */
export function insertRow(tableName, raw) {
  const table = getTable(tableName);
  const row = buildRow(table, raw);
  table.nextId += 1;
  table.rows.push(row);
  for (const [column, index] of table.indexes) addToIndex(index, row, column);
  state.stats.inserts += 1;
  return row;
}


/**
 * Adds several rows; if one is rejected none of them is added.
 * @param tableName - table name
 * @param rawRows - list of raw row objects
 */
export function insertMany(tableName, rawRows) {
  const table = getTable(tableName);
  const savedRows = table.rows.length;
  const savedId = table.nextId;
  try {
    return rawRows.map((raw) => insertRow(tableName, raw));
  } catch (error) {
    table.rows.length = savedRows;
    table.nextId = savedId;
    rebuildIndexes(table);
    throw error;
  }
}


/**
 * Updates the rows that match a where text and returns how many changed.
 * @param tableName - table name
 * @param whereText - where expression, or an empty string for every row
 * @param changes - an object of raw column values to set
 */
export function updateRows(tableName, whereText, changes) {
  const table = getTable(tableName);
  const matched = matchingRows(table, whereText);
  for (const row of matched) {
    for (const [key, raw] of Object.entries(changes)) {
      const column = table.columns.find((c) => c.name === key);
      if (!column) throw new TableError("UNKNOWN_COLUMN", `unknown column ${key}`);
      row[key] = coerceValue(column.type, raw, key);
    }
  }
  rebuildIndexes(table);
  return matched.length;
}


/**
 * Deletes the rows that match a where text and returns how many were removed.
 * @param tableName - table name
 * @param whereText - where expression, or an empty string for every row
 */
export function deleteRows(tableName, whereText) {
  const table = getTable(tableName);
  const doomed = new Set(matchingRows(table, whereText));
  table.rows = table.rows.filter((row) => !doomed.has(row));
  rebuildIndexes(table);
  return doomed.size;
}


/**
 * Creates an index on a column so equality lookups do not scan the table.
 * @param tableName - table name
 * @param column - column name
 */
export function createIndex(tableName, column) {
  const table = getTable(tableName);
  if (!table.columns.some((c) => c.name === column)) throw new TableError("UNKNOWN_COLUMN", `unknown column ${column}`);
  table.indexes.set(column, new Map());
  rebuildIndexes(table);
}
