// The matching part of the table store.
import { state } from "./state.mjs";
import { getTable } from "./tables.mjs";
import { parseWhere } from "./grammar.mjs";
import { evalWhere } from "./whereeval.mjs";


/**
 * Adds a row to an index of one column.
 * @param index - Map of value key to list of rows
 * @param row - the row
 * @param column - the indexed column
 */
export function addToIndex(index, row, column) {
  const key = indexKey(row[column]);
  if (!index.has(key)) index.set(key, []);
  index.get(key).push(row);
}


/** Turns a stored value into the text key an index uses. */
export function indexKey(value) {
  return value instanceof Date ? `d:${value.getTime()}` : `${typeof value}:${JSON.stringify(value)}`;
}


/**
 * Rebuilds every index of a table from its rows.
 * @param table - the table
 */
export function rebuildIndexes(table) {
  for (const column of table.indexes.keys()) {
    const index = new Map();
    for (const row of table.rows) addToIndex(index, row, column);
    table.indexes.set(column, index);
  }
}


/**
 * Says how a where text would run on a table: `scan`, or `index on <column>` for a plain equality on an indexed column.
 * @param tableName - table name
 * @param whereText - where expression
 */
export function explainWhere(tableName, whereText) {
  const table = getTable(tableName);
  const tree = parseWhere(whereText);
  if (tree.op === "==" && tree.left.op === "col" && tree.right.op === "lit" && table.indexes.has(tree.left.name)) return `index on ${tree.left.name}`;
  return "scan";
}


/**
 * Returns the rows of a table that match a where text; a plain equality on an indexed column uses the index.
 * @param table - the table
 * @param whereText - where expression, or an empty string for every row
 */
export function matchingRows(table, whereText) {
  if (!whereText || !whereText.trim()) {
    state.stats.rowsScanned += table.rows.length;
    return [...table.rows];
  }
  const tree = parseWhere(whereText);
  if (tree.op === "==" && tree.left.op === "col" && tree.right.op === "lit" && table.indexes.has(tree.left.name)) {
    state.stats.indexHits += 1;
    const found = table.indexes.get(tree.left.name).get(indexKey(tree.right.value)) || [];
    state.stats.rowsScanned += found.length;
    return [...found];
  }
  state.stats.rowsScanned += table.rows.length;
  return table.rows.filter((row) => Boolean(evalWhere(tree, row)));
}
