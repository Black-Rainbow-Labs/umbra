// The tables part of the table store.
import { TableError, state } from "./state.mjs";
import { getType } from "./types.mjs";


/**
 * Creates a table from column definitions.
 * @param name - table name
 * @param columns - list of { name, type, required, unique, default }
 */
export function createTable(name, columns) {
  if (state.tables.has(name)) throw new TableError("TABLE_EXISTS", `table ${name} already exists`);
  if (!Array.isArray(columns) || columns.length === 0) throw new TableError("BAD_SCHEMA", `table ${name} needs columns`);
  const seen = new Set();
  for (const column of columns) {
    if (seen.has(column.name)) throw new TableError("BAD_SCHEMA", `duplicate column ${column.name}`);
    seen.add(column.name);
    getType(column.type);
  }
  const table = { name, columns: columns.map((c) => ({ required: false, unique: false, default: null, ...c })), rows: [], indexes: new Map(), nextId: 1 };
  state.tables.set(name, table);
  return table;
}


/**
 * Returns a table or throws NO_TABLE.
 * @param name - table name
 */
export function getTable(name) {
  const table = state.tables.get(name);
  if (!table) throw new TableError("NO_TABLE", `no table named ${name}`);
  return table;
}


/** Returns the table names in creation order. */
export function tableNames() {
  return [...state.tables.keys()];
}


/**
 * Removes a table.
 * @param name - table name
 */
export function dropTable(name) {
  getTable(name);
  state.tables.delete(name);
}


/** Returns how many rows a table has. */
export function rowCount(name) {
  return getTable(name).rows.length;
}
