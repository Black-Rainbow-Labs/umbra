// The state part of the table store.


// An in memory table store with typed columns, a where language, grouping, joins and text output.
export const state = {
  tables: new Map(),
  types: new Map(),
  functions: new Map(),
  stats: { queries: 0, rowsScanned: 0, indexHits: 0, inserts: 0 },
  log: [],
  maxLog: 50,
};


/** Error raised by the table store; `code` says what went wrong. */
export class TableError extends Error {
  /**
   * Builds the error.
   * @param code - short code such as NO_TABLE, BAD_VALUE or BAD_WHERE
   * @param message - human readable description
   */
  constructor(code, message) {
    super(message);
    this.name = "TableError";
    this.code = code;
  }
}


/** Removes every table, custom type, custom function and log entry, and zeroes the counters. */
export function resetState() {
  state.tables.clear();
  state.types.clear();
  state.functions.clear();
  state.log.length = 0;
  for (const key of Object.keys(state.stats)) state.stats[key] = 0;
}


/** Returns a copy of the counters. */
export function getStats() {
  return { ...state.stats };
}


/** Returns a copy of the most recent query log entries, oldest first. */
export function getQueryLog() {
  return state.log.map((entry) => ({ ...entry }));
}


/**
 * Adds a query to the log and counts it; the log keeps only the most recent entries.
 * @param table - table name
 * @param where - the where text, or an empty string
 * @param rows - number of rows returned
 */
export function recordQuery(table, where, rows) {
  state.stats.queries += 1;
  state.log.push({ seq: state.stats.queries, table, where, rows });
  while (state.log.length > state.maxLog) state.log.shift();
}
