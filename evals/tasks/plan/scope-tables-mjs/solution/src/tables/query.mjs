// The query part of the table store.
import { TableError, recordQuery } from "./state.mjs";
import { getTable } from "./tables.mjs";
import { FUNCTIONS } from "./whereeval.mjs";
import { matchingRows } from "./matching.mjs";


/**
 * Compares two values for sorting; null sorts last, dates by time, text by code point.
 * @param a - first value
 * @param b - second value
 */
export function compareForSort(a, b) {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1;
  if (b === null || b === undefined) return -1;
  const x = a instanceof Date ? a.getTime() : a;
  const y = b instanceof Date ? b.getTime() : b;
  return x < y ? -1 : x > y ? 1 : 0;
}


/**
 * Sorts rows by a list of keys such as `["name", "-age"]`; a leading minus sorts descending.
 * @param rows - the rows
 * @param keys - list of column names
 */
export function sortRows(rows, keys) {
  const specs = keys.map((key) => (key.startsWith("-") ? { column: key.slice(1), sign: -1 } : { column: key, sign: 1 }));
  return [...rows].sort((a, b) => {
    for (const { column, sign } of specs) {
      const c = compareForSort(a[column], b[column]);
      if (c !== 0) return (a[column] == null || b[column] == null ? 1 : sign) * c;
    }
    return a.id - b.id;
  });
}


/**
 * Runs a query on one table and returns the matching rows as copies.
 * @param tableName - table name
 * @param options - { where, columns, orderBy, limit, offset, distinct }
 */
export function selectRows(tableName, options = {}) {
  const table = getTable(tableName);
  let rows = matchingRows(table, options.where || "");
  if (options.orderBy && options.orderBy.length) rows = sortRows(rows, options.orderBy);
  const columns = options.columns && options.columns.length ? options.columns : ["id", ...table.columns.map((c) => c.name)];
  for (const column of columns) if (column !== "id" && !table.columns.some((c) => c.name === column)) throw new TableError("UNKNOWN_COLUMN", `unknown column ${column}`);
  let result = rows.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]])));
  if (options.distinct) result = uniqueRows(result);
  const offset = options.offset || 0;
  result = result.slice(offset, options.limit === undefined ? undefined : offset + options.limit);
  recordQuery(tableName, options.where || "", result.length);
  return result;
}


/**
 * Removes repeated rows, keeping the first of each.
 * @param rows - list of plain row objects
 */
function uniqueRows(rows) {
  const seen = new Set();
  return rows.filter((row) => {
    const key = JSON.stringify(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}


/**
 * Counts rows of a table that match a where text; this is the function behind the where language's count_where.
 * @param tableName - table name
 * @param whereText - where expression
 */
export function countWhere(tableName, whereText = "") {
  return matchingRows(getTable(tableName), whereText).length;
}


FUNCTIONS.count_where = (tableName, whereText) => countWhere(tableName, whereText);
