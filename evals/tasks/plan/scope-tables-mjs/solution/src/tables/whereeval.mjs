// The whereeval part of the table store.
import { TableError, state } from "./state.mjs";


export const FUNCTIONS = {
  upper: (v) => (v === null ? null : String(v).toUpperCase()),
  lower: (v) => (v === null ? null : String(v).toLowerCase()),
  len: (v) => (v === null ? 0 : String(v).length),
  abs: (v) => (v === null ? null : Math.abs(v)),
  round: (v, digits = 0) => (v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits),
  contains: (text, part) => text !== null && String(text).includes(String(part)),
  startswith: (text, part) => text !== null && String(text).startsWith(String(part)),
  endswith: (text, part) => text !== null && String(text).endsWith(String(part)),
  coalesce: (...values) => values.find((v) => v !== null && v !== undefined) ?? null,
  year: (d) => (d instanceof Date ? d.getUTCFullYear() : null),
  month: (d) => (d instanceof Date ? d.getUTCMonth() + 1 : null),
  day: (d) => (d instanceof Date ? d.getUTCDate() : null),
};


/**
 * Registers a function the where language can call.
 * @param name - function name, lowercase
 * @param fn - function of the evaluated arguments; the row is available as `this.row`
 */
export function registerFunction(name, fn) {
  state.functions.set(name.toLowerCase(), fn);
}


/**
 * Looks a function up, custom functions first.
 * @param name - function name
 */
function lookupFunction(name) {
  const fn = state.functions.get(name) || FUNCTIONS[name];
  if (!fn) throw new TableError("BAD_WHERE", `unknown function ${name}`);
  return fn;
}


/**
 * Converts a SQL like pattern with % and _ to a regular expression.
 * @param pattern - the like pattern
 */
function likeToRegExp(pattern) {
  const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".");
  return new RegExp(`^${escaped}$`, "is");
}


/**
 * Compares two values for the where language; null never compares true except with is null.
 * @param op - the operator
 * @param a - left value
 * @param b - right value
 */
function compareValues(op, a, b) {
  if (a === null || b === null || a === undefined || b === undefined) return false;
  const x = a instanceof Date ? a.getTime() : a;
  const y = b instanceof Date ? b.getTime() : b;
  switch (op) {
    case "==": return x === y;
    case "!=": return x !== y;
    case "<": return x < y;
    case ">": return x > y;
    case "<=": return x <= y;
    default: return x >= y;
  }
}


/**
 * Evaluates a parsed where tree against one row.
 * @param node - a tree from parseWhere
 * @param row - a stored row
 */
export function evalWhere(node, row) {
  switch (node.op) {
    case "lit": return node.value;
    case "col": return row[node.name] === undefined ? null : row[node.name];
    case "and": return Boolean(evalWhere(node.left, row)) && Boolean(evalWhere(node.right, row));
    case "or": return Boolean(evalWhere(node.left, row)) || Boolean(evalWhere(node.right, row));
    case "not": return !evalWhere(node.operand, row);
    case "neg": return -evalWhere(node.operand, row);
    case "isnull": return evalWhere(node.operand, row) === null;
    case "like": return likeToRegExp(evalWhere(node.right, row)).test(String(evalWhere(node.left, row)));
    case "in": return node.list.some((item) => compareValues("==", evalWhere(node.left, row), evalWhere(item, row)));
    case "call": return lookupFunction(node.name).apply({ row }, node.args.map((arg) => evalWhere(arg, row)));
    case "+": return evalWhere(node.left, row) + evalWhere(node.right, row);
    case "-": return evalWhere(node.left, row) - evalWhere(node.right, row);
    case "*": return evalWhere(node.left, row) * evalWhere(node.right, row);
    case "/": return evalWhere(node.left, row) / evalWhere(node.right, row);
    case "%": return evalWhere(node.left, row) % evalWhere(node.right, row);
    default: return compareValues(node.op, evalWhere(node.left, row), evalWhere(node.right, row));
  }
}
