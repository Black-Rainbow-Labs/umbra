// The aggregate part of the table store.
import { TableError, recordQuery, state } from "./state.mjs";
import { getTable } from "./tables.mjs";
import { indexKey } from "./matching.mjs";
import { compareForSort } from "./query.mjs";


const AGGREGATES = {
  count: (values) => values.length,
  sum: (values) => values.reduce((a, b) => a + b, 0),
  avg: (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null),
  min: (values) => (values.length ? values.reduce((a, b) => (compareForSort(a, b) <= 0 ? a : b)) : null),
  max: (values) => (values.length ? values.reduce((a, b) => (compareForSort(a, b) >= 0 ? a : b)) : null),
  first: (values) => (values.length ? values[0] : null),
  last: (values) => (values.length ? values[values.length - 1] : null),
  median: (values) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  },
  variance: (values) => {
    if (!values.length) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
  },
  distinct: (values) => new Set(values.map((v) => JSON.stringify(v))).size,
};


/**
 * Returns the names of the aggregate functions.
 */
export function aggregateNames() {
  return Object.keys(AGGREGATES);
}


/**
 * Groups rows and computes aggregates, for example `{ total: ["sum", "amount"] }` grouped by `city`.
 * @param rows - list of row objects
 * @param groupBy - list of column names to group by, empty for one group
 * @param specs - object of output name to [aggregate, column]
 */
export function aggregateRows(rows, groupBy, specs) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify(groupBy.map((column) => row[column]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  if (groups.size === 0 && groupBy.length === 0) groups.set("[]", []);
  const result = [];
  for (const members of groups.values()) {
    const out = {};
    for (const column of groupBy) out[column] = members[0][column];
    for (const [name, [fn, column]] of Object.entries(specs)) {
      if (!AGGREGATES[fn]) throw new TableError("BAD_AGGREGATE", `unknown aggregate ${fn}`);
      const values = members.map((m) => m[column]).filter((v) => v !== null && v !== undefined);
      out[name] = AGGREGATES[fn](fn === "count" && column === "*" ? members : values);
    }
    result.push(out);
  }
  return result;
}


/**
 * Joins two tables on equal columns and returns rows whose keys are `table.column`.
 * @param leftName - left table name
 * @param rightName - right table name
 * @param on - [leftColumn, rightColumn]
 * @param kind - "inner" or "left"
 */
export function joinTables(leftName, rightName, on, kind = "inner") {
  const left = getTable(leftName);
  const right = getTable(rightName);
  const lookup = new Map();
  for (const row of right.rows) {
    const key = indexKey(row[on[1]]);
    if (!lookup.has(key)) lookup.set(key, []);
    lookup.get(key).push(row);
  }
  const result = [];
  for (const l of left.rows) {
    const matches = l[on[0]] === null ? [] : lookup.get(indexKey(l[on[0]])) || [];
    if (matches.length === 0 && kind === "left") matches.push(null);
    for (const r of matches) {
      const out = {};
      for (const c of ["id", ...left.columns.map((c) => c.name)]) out[`${leftName}.${c}`] = l[c];
      for (const c of ["id", ...right.columns.map((c) => c.name)]) out[`${rightName}.${c}`] = r ? r[c] : null;
      result.push(out);
    }
  }
  state.stats.rowsScanned += left.rows.length + right.rows.length;
  recordQuery(`${leftName}+${rightName}`, "", result.length);
  return result;
}
